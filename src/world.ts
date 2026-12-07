/**
 * MiniMax 生图 World。
 *
 * 职责:把 bot 的"画一张图"变成一次 MiniMax-H3-Image 调用,成图落盘进作品库,
 * 并把图片字节以 blob 附回工具回执——桌宠在对话里能直接看见图。
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BlobInput,
  ToolCallContext,
  ToolDef,
  World,
  WorldHost,
  WorldWebUiDecl,
} from 'cortico/core/types.ts';
import type { Language } from 'cortico/core/language.ts';
import { nowIso, readTextFile } from 'cortico/core/util.ts';
import { writeSecretFile } from 'cortico/config-file.ts';
import { minimaxImageConfigGroup, type MinimaxImageConfigSection } from './config.ts';
import {
  AREA_LEVELS,
  MAX_N,
  MIN_TIMEOUT_MS,
  MODELS,
  MinimaxApiError,
  MinimaxInputError,
  OUTPUT_FORMATS,
  callMinimax,
  describeItemError,
  loadReferenceImage,
  type MinimaxImageItem,
  validateAspectRatio,
  validateCount,
  validatePrompt,
  sniffMime,
  type MinimaxRequestSpec,
} from './minimax.ts';
import { appendGallery, galleryDir, readGallery, renderGallery } from './gallery.ts';
import { STYLE_IDS, composePrompt } from './style-presets.ts';

/** 环境提示词模板。给模型的文本。 */
const ENV_PROMPT_FILE = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));

/**
 * 连接探测的超时(毫秒)。探测只验鉴权、不等生成,20 秒足够;生成请求那 600 秒不适用。
 */
const PROBE_TIMEOUT_MS = 20_000;

/** 全部工具的声明;定义里的 describe 与 `tools()` 都取它。 */
export const MINIMAX_TOOL_DECLS: ReadonlyArray<Omit<ToolDef, 'handler'>> = [
  {
    name: 'minimax_draw',
    description:
      'Draw or edit an image with MiniMax-H3-Image. Give the picture itself in prompt; put style into the style option. ' +
      'Pass referenceImages (local file paths) to edit an existing picture instead of drawing from scratch. ' +
      'The image is saved on disk and attached to this conversation. ' +
      'Output size, aspect ratio and resolution are fixed in the World settings and cannot be changed per call.',
    tags: ['act'],
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        prompt: {
          type: 'string',
          description: 'What to draw: subject, action, scene, mood, lighting. Any language.',
        },
        style: {
          type: 'string',
          enum: [...STYLE_IDS],
          description: 'Optional art style. It is written into the prompt, not a separate upstream option.',
        },
        referenceImages: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional local image paths to edit. The chosen files are uploaded to MiniMax. ' +
            'JPG, PNG, WEBP, HEIC or HEIF; each side 128-8192 px; at most 16 files.',
        },
        // 尺寸、比例与清晰度由设置固定,不在参数里:设置说了算,调用时传了也忽略。
        n: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_N,
          description: 'How many images to generate, 1-10. Default 1.',
        },
        model: {
          type: 'string',
          enum: [...MODELS],
          description: 'Model to use. Defaults to the configured one.',
        },
        outputFormat: {
          type: 'string',
          enum: [...OUTPUT_FORMATS],
          description: 'Output file format. Defaults to jpeg.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'minimax_list',
    description: 'List the images this World has produced, newest first, with their prompts and file names.',
    tags: ['read'],
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
];

export interface MinimaxImageWorldOptions {
  /** `worlds.minimax-image` 的活引用。 */
  cfg: MinimaxImageConfigSection;
  timezone: string;
  /** 部署的数据目录;成图与索引都落在这里。 */
  dataDir: string;
  /** 部署目录;部署 .env 在这里。 */
  botDir: string;
  /** 读密钥。 */
  secret(name: string): string;
  /** 写密钥进部署 .env。 */
  storeSecret(name: string, value: string): void;
  /** 发请求用的 fetch;测试注入假实现,线上走全局。 */
  fetchImpl?: typeof fetch;
}

export class MinimaxImageWorld implements World {
  readonly id = 'minimax-image';

  constructor(private readonly opts: MinimaxImageWorldOptions) {}

  /** 发请求用的 fetch。 */
  private fetch(): typeof fetch {
    return this.opts.fetchImpl ?? fetch;
  }

  /** 环境提示词里报当前模型、清晰度与比例,别的由工具说明讲。 */
  envPromptVars(): Record<string, string> {
    return {
      'minimax-image.model': this.opts.cfg.model,
      'minimax-image.area': this.opts.cfg.area,
      'minimax-image.aspectRatio': this.opts.cfg.aspectRatio,
    };
  }

  tools(): ToolDef[] {
    return [this.drawTool(), this.listTool()];
  }

  webUi(language: Language = 'zh'): WorldWebUiDecl {
    const zh = language === 'zh';
    const keyName = this.opts.cfg.secretEnv;
    const hasKey = !!this.opts.secret(keyName).trim();
    return {
      label: zh ? 'MiniMax 生图' : 'MiniMax Image',
      lamps: [
        hasKey
          ? { label: zh ? '密钥' : 'Key', state: 'online' as const, hint: zh ? '已配置' : 'configured' }
          : { label: zh ? '密钥' : 'Key', state: 'offline' as const, hint: zh ? '未配置' : 'not configured' },
      ],
      badges: [
        { label: zh ? '模型' : 'Model', value: this.opts.cfg.model, tone: 'plain' as const },
        hasKey
          ? { label: zh ? '密钥' : 'Key', value: zh ? '已配置' : 'set', tone: 'on' as const }
          : { label: zh ? '密钥' : 'Key', value: zh ? '未配置' : 'unset', tone: 'off' as const },
      ],
      panels: [
        {
          id: 'setup',
          title: zh ? '快速配置' : 'Quick setup',
          description: zh
            ? '填接口地址与密钥,选清晰度与画面比例。密钥值写进部署 .env,只本人可读;页面只显示有没有配。清晰度与比例在这里选了就固定,画图时不再接受别的。'
            : 'Set the endpoint and the key, pick the resolution and aspect ratio. The key value goes into the deployment .env, readable only by you. Resolution and ratio chosen here are fixed for every draw.',
          getMethods: ['state'],
        },
      ],
      invoke: (panel, method, args) => this.invoke(panel, method, args),
      config: [minimaxImageConfigGroup(language)],
      promptDocs: [
        {
          key: 'worlds.minimax-image.envPrompt',
          title: zh ? 'MiniMax 生图 · 环境提示词' : 'MiniMax Image · env prompt',
          description: zh ? '本 World 进 system 前缀的那一段。' : 'The paragraph this World adds to the system prefix.',
          path: ENV_PROMPT_FILE,
          role: 'envPrompt',
          vars: [
            { name: 'minimax-image.model', description: zh ? '当前模型名。' : 'The current model.' },
            { name: 'minimax-image.area', description: zh ? '当前清晰度档位。' : 'The current resolution level.' },
            { name: 'minimax-image.aspectRatio', description: zh ? '当前画面比例。' : 'The current aspect ratio.' },
          ],
        },
      ],
    };
  }

  async start(_host: WorldHost): Promise<void> {}

  async stop(): Promise<void> {}

  /** 面板的数据面。 */
  async invoke(panel: string, method: string, args: unknown[]): Promise<unknown> {
    if (panel !== 'setup') throw new Error(`没有叫 ${panel} 的面板`);
    switch (method) {
      case 'state':
        return this.panelState();
      case 'setKey':
        return this.setKey(args[0]);
      case 'clearKey':
        return this.clearKey();
      case 'test':
        return this.testConnection();
      default:
        throw new Error(`没有叫 ${method} 的方法`);
    }
  }

  private panelState(): {
    baseUrl: string;
    model: string;
    area: string;
    aspectRatio: string;
    keyEnv: string;
    keySet: boolean;
  } {
    const keyEnv = this.opts.cfg.secretEnv;
    return {
      baseUrl: this.opts.cfg.baseUrl,
      model: this.opts.cfg.model,
      area: this.opts.cfg.area,
      aspectRatio: this.opts.cfg.aspectRatio,
      keyEnv,
      keySet: !!this.opts.secret(keyEnv).trim(),
    };
  }

  /**
   * 探测接口地址与密钥是否可用。
   *
   * 打的是 OpenAI 兼容层的 `GET /v1/models`——它只验鉴权,**不生成图片、不计费**,
   * 所以可以放心反复点。H3 生图端点没有零成本的探测方式,真发一次会出图并计费,不在这里做。
   *
   * 判定要看两层:HTTP 状态码,以及**信封里 `base_resp.status_code`**(上游会把失败包在
   * HTTP 200 里,只看状态码会把鉴权失败当成成功)。
   */
  private async testConnection(): Promise<{ ok: boolean; message: string }> {
    const keyEnv = this.opts.cfg.secretEnv;
    const apiKey = this.opts.secret(keyEnv).trim();
    if (!apiKey) return { ok: false, message: `还没配密钥,先在上面填 ${keyEnv}。` };

    const url = `${this.opts.cfg.baseUrl.trim().replace(/\/+$/, '')}/v1/models`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('timeout')), PROBE_TIMEOUT_MS);
    let res: Response;
    try {
      res = await this.fetch()(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        return { ok: false, message: `${PROBE_TIMEOUT_MS / 1000} 秒内没有回应,连不上 ${url}。` };
      }
      return { ok: false, message: `连不上 ${url}:${err instanceof Error ? err.message : String(err)}` };
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        message: `密钥不被接受(HTTP ${res.status})。国内站的密钥配 api.minimaxi.com,国际站的配 api.minimax.io,两套不能混用。`,
      };
    }
    if (res.status === 404) {
      return { ok: false, message: `${url} 不存在(HTTP 404)。接口地址可能填错了,或者这不是 MiniMax 官方地址。` };
    }
    if (!res.ok) {
      return { ok: false, message: `上游返回 HTTP ${res.status},这次探测没通过。` };
    }

    const raw = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, message: `${url} 返回的不是 JSON,这个地址可能不是 MiniMax 官方接口。` };
    }
    // 上游会把失败包在 HTTP 200 里:只看状态码会把鉴权失败当成成功。
    const baseResp = (parsed as { base_resp?: { status_code?: unknown; status_msg?: unknown } }).base_resp;
    const code = baseResp?.status_code;
    if (typeof code === 'number' && code !== 0) {
      const msg = typeof baseResp?.status_msg === 'string' ? baseResp.status_msg.trim() : '';
      const hint = code === 1004 || code === 2049 ? '密钥有问题。' : code === 1008 ? '账户余额不足。' : code === 1002 ? '被限流了,稍后再试。' : '';
      return { ok: false, message: `上游拒绝了这次请求:${msg || '未知原因'}(错误码 ${code})。${hint}` };
    }
    if (res.status === 429) {
      return { ok: true, message: '密钥可用,只是此刻被限流,稍后再试。' };
    }
    return { ok: true, message: '连接正常:地址通、密钥被接受。这次没有生成图片,不计费。' };
  }

  private setKey(raw: unknown): { ok: true } {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) throw new Error('密钥不能为空');
    if (/\s/.test(value)) throw new Error('密钥里不能有空白字符');
    this.opts.storeSecret(this.opts.cfg.secretEnv, value);
    return { ok: true };
  }

  /**
   * 清除密钥。
   *
   * `ctx.storeSecret` 拒绝空值(框架不允许 .env 里出现空值行),所以这里直接改
   * 部署 .env:删掉这一行,再从进程环境里摘掉——密钥读取先看进程环境,两者都要清。
   * 做法与框架给 provider 端点清密钥一致:整份重写,0600 权限,原子替换。
   */
  private clearKey(): { ok: true } {
    const name = this.opts.cfg.secretEnv;
    const envPath = join(this.opts.botDir, '.env');
    if (existsSync(envPath)) {
      const lines = readTextFile(envPath)
        .split(/\r?\n/)
        .filter((line) => line.split('=')[0]?.trim() !== name);
      writeSecretFile(envPath, lines.filter(Boolean).join('\n') + '\n');
    }
    delete process.env[name];
    return { ok: true };
  }

  private drawTool(): ToolDef {
    return {
      ...MINIMAX_TOOL_DECLS[0],
      // 一次生成可能跑满 600 秒,允许被打断。
      interruptible: true,
      handler: async (args, ctx: ToolCallContext) => {
        const apiKey = this.opts.secret(this.opts.cfg.secretEnv).trim();
        if (!apiKey) {
          return `[bad input] 还没配置 MiniMax 密钥。在 ${this.opts.cfg.secretEnv} 里填,或在「MiniMax 生图」页面上填一次。`;
        }

        const prompt = typeof args.prompt === 'string' ? args.prompt : '';
        const style = typeof args.style === 'string' && args.style ? args.style : undefined;
        // 尺寸、比例与清晰度全部来自设置。调用时即便传了 size / aspectRatio / area 也一律忽略——设置说了算。
        const area = this.opts.cfg.area;
        const aspectRatio = this.opts.cfg.aspectRatio;
        const model = typeof args.model === 'string' && args.model ? args.model : this.opts.cfg.model;
        const formatRaw = typeof args.outputFormat === 'string' && args.outputFormat ? args.outputFormat : undefined;
        const n = args.n === undefined ? 1 : Number(args.n);
        const referencePaths = Array.isArray(args.referenceImages)
          ? args.referenceImages.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
          : [];

        let spec: MinimaxRequestSpec;
        try {
          validatePrompt(prompt);
          validateCount(n);
          if (!MODELS.includes(model as (typeof MODELS)[number])) {
            throw new MinimaxInputError(`模型只能是 ${MODELS.join(' 或 ')},收到的是「${model}」`);
          }
          // 设置值也要过一遍校验:配置文件可能被手改成 schema 之外的值。
          if (area !== 'auto' && !AREA_LEVELS.includes(area as (typeof AREA_LEVELS)[number])) {
            throw new MinimaxInputError(`设置里的清晰度只能是 auto 或 ${AREA_LEVELS.join(' / ')},收到的是「${area}」`);
          }
          validateAspectRatio(aspectRatio);
          if (formatRaw && !OUTPUT_FORMATS.includes(formatRaw as (typeof OUTPUT_FORMATS)[number])) {
            throw new MinimaxInputError(`输出格式只能是 ${OUTPUT_FORMATS.join(' / ')},收到的是「${formatRaw}」`);
          }
          const referenceImages = [];
          for (const path of referencePaths) {
            referenceImages.push(await loadReferenceImage(path));
          }
          spec = {
            model,
            prompt: composePrompt(prompt, style),
            n,
            aspectRatio,
            area,
            outputFormat: formatRaw as MinimaxRequestSpec['outputFormat'],
            referenceImages,
          };
        } catch (err) {
          if (err instanceof MinimaxInputError) return `[bad input] ${err.message}`;
          throw err;
        }

        let response;
        try {
          response = await callMinimax({
            baseUrl: this.opts.cfg.baseUrl,
            apiKey,
            spec,
            timeoutMs: Math.max(this.opts.cfg.timeoutSeconds * 1000, MIN_TIMEOUT_MS),
            signal: ctx.signal,
            fetchImpl: this.fetch(),
          });
        } catch (err) {
          if (err instanceof MinimaxApiError) return `[tool failed] ${err.message}`;
          if (err instanceof MinimaxInputError) return `[bad input] ${err.message}`;
          throw err;
        }

        return await this.collect(spec, response);
      },
    };
  }

  /** 落盘、记索引、把图片字节附回回执。 */
  private async collect(
    spec: MinimaxRequestSpec,
    response: { data?: MinimaxImageItem[] },
  ): Promise<string | { text: string; blobs?: BlobInput[] }> {
    const items = response.data ?? [];
    const dir = galleryDir(this.opts.dataDir);
    await mkdir(dir, { recursive: true });

    const blobs: BlobInput[] = [];
    const saved: string[] = [];
    const failed: string[] = [];
    const createdAt = nowIso(this.opts.timezone);
    const stamp = createdAt.replace(/:/g, '-');

    for (const [index, item] of items.entries()) {
      if (item.error) {
        failed.push(describeItemError(item.error.code, item.error.message));
        continue;
      }
      // 上游可能给下载地址,也可能直接给 base64 数据;两种都要收下。
      let bytes: Uint8Array;
      if (item.b64_json) {
        try {
          bytes = new Uint8Array(Buffer.from(item.b64_json, 'base64'));
        } catch (err) {
          failed.push(`这一张的 base64 数据解不开:${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
      } else if (item.url) {
        try {
          const res = await this.fetch()(item.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          bytes = new Uint8Array(await res.arrayBuffer());
        } catch (err) {
          failed.push(`下载成图失败:${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
      } else {
        failed.push('这一张既没有下载地址也没有图片数据');
        continue;
      }

      // 扩展名与 MIME 按**实际字节**判,不按请求里写的格式:上游给什么就存什么。
      // 认不出图片就如实说没成——base64 解出来可能是垃圾,别把坏文件存进作品库。
      const sniffed = sniffMime(bytes);
      if (!sniffed) {
        failed.push('这一张的数据不是能认出来的图片');
        continue;
      }
      const mime = sniffed;
      const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/heic' ? 'heic' : 'jpg';
      const id = `${stamp}-${index + 1}`;
      const file = `${id}.${ext}`;
      await writeFile(join(dir, file), bytes);

      await appendGallery(this.opts.dataDir, {
        id,
        createdAt,
        prompt: spec.prompt,
        revisedPrompt: item.revised_prompt,
        model: spec.model,
        size: item.size,
        file,
        edited: !!spec.referenceImages?.length,
      });

      blobs.push({ bytes, mime, name: file, fallbackText: `成图 ${file}` });
      saved.push(`${file}${item.size ? `(${item.size})` : ''}`);
    }

    const parts: string[] = [];
    if (saved.length) parts.push(`出了 ${saved.length} 张:${saved.join('、')}。已存进作品库,目录 ${dir}。`);
    if (failed.length) parts.push(`有 ${failed.length} 张没成:${failed.join(';')}。`);
    if (!saved.length && !failed.length) parts.push('上游没有返回任何图片。');
    if (spec.referenceImages?.length) {
      parts.push(`这次是照着 ${spec.referenceImages.length} 张参考图改的。`);
    }
    const revised = items.find((i) => i.revised_prompt)?.revised_prompt;
    if (revised && revised !== spec.prompt) {
      parts.push(`上游把提示词改写成了:「${revised}」。`);
    }
    const text = parts.join('');
    return blobs.length ? { text, blobs } : text;
  }

  private listTool(): ToolDef {
    return {
      ...MINIMAX_TOOL_DECLS[1],
      handler: async () => renderGallery(await readGallery(this.opts.dataDir)),
    };
  }
}
