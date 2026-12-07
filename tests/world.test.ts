import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolCallContext } from 'cortico/core/types.ts';
import { dryMountWorld, fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { MINIMAX_IMAGE } from '../src/definition.ts';
import { MINIMAX_IMAGE_DEFAULTS, type MinimaxImageConfigSection } from '../src/config.ts';
import { MinimaxImageWorld, MINIMAX_TOOL_DECLS } from '../src/world.ts';
import { GALLERY_DIR_NAME, readGallery } from '../src/gallery.ts';
import { fakeFetch, makePng, tinyPng } from './helpers/fake-fetch.ts';

let scratchDir: string;
beforeEach(() => {
  scratchDir = mkdtempSync(join(tmpdir(), 'minimax-image-'));
});
afterEach(() => rmSync(scratchDir, { recursive: true, force: true }));

/** 造一个 World,密钥与 fetch 都可注入。 */
function makeWorld(opts: {
  key?: string;
  fetchImpl?: typeof fetch;
  cfg?: Partial<MinimaxImageConfigSection>;
} = {}): MinimaxImageWorld {
  const secrets = new Map<string, string>();
  if (opts.key) secrets.set(MINIMAX_IMAGE_DEFAULTS.secretEnv, opts.key);
  return new MinimaxImageWorld({
    cfg: { ...MINIMAX_IMAGE_DEFAULTS, ...opts.cfg },
    timezone: 'Asia/Shanghai',
    dataDir: scratchDir,
    botDir: scratchDir,
    secret: (name) => secrets.get(name) ?? '',
    storeSecret: (name, value) => {
      secrets.set(name, value);
    },
    fetchImpl: opts.fetchImpl,
  });
}

const CALL_CTX = {} as ToolCallContext;

/** 拿工具。 */
function toolOf(world: MinimaxImageWorld, name: string) {
  const t = world.tools().find((x) => x.name === name);
  if (!t) throw new Error(`没有工具 ${name}`);
  return t;
}

describe('MiniMax 生图 World', () => {
  it('干装载不报失败:装载器会接受它', async () => {
    const report = await dryMountWorld(MINIMAX_IMAGE, { scratchDir });
    expect(report.failures).toEqual([]);
  });

  it('id 与配置段符合命名规则', () => {
    expect(MINIMAX_IMAGE.id).toBe('minimax-image');
    expect(MINIMAX_IMAGE.defaults().enabled).toBe(false);
  });

  it('没配密钥时给出可操作的提示,不联网', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: '一只猫' }, CALL_CTX);
    expect(String(res)).toContain('还没配置 MiniMax 密钥');
    expect(f.calls).toHaveLength(0);
  });

  it('出图后成图落盘、作品库有索引、图以 blob 附回回执', async () => {
    const f = fakeFetch((call) => {
      if (call.url.startsWith('https://api.')) {
        return { json: { data: [{ url: 'https://cdn.example/1.jpg', size: '2720x1536' }] } };
      }
      return { bytes: tinyPng() };
    });
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: '一只猫', n: 1 }, CALL_CTX);

    expect(typeof res).toBe('object');
    const outcome = res as { text: string; blobs?: Array<{ bytes: Uint8Array; mime: string; name?: string }> };
    expect(outcome.text).toContain('出了 1 张');
    expect(outcome.blobs).toHaveLength(1);
    // 扩展名与 MIME 按**实际字节**判:这里的假 fetch 回的是 PNG 字节。
    expect(outcome.blobs?.[0].mime).toBe('image/png');
    expect(outcome.blobs?.[0].name).toMatch(/\.png$/);
    expect(outcome.blobs?.[0].bytes.length).toBeGreaterThan(0);

    const dir = join(scratchDir, GALLERY_DIR_NAME);
    expect(existsSync(dir)).toBe(true);
    const index = await readGallery(scratchDir);
    expect(index.entries).toHaveLength(1);
    expect(index.entries[0].prompt).toBe('一只猫');
    expect(index.entries[0].size).toBe('2720x1536');
    expect(index.entries[0].edited).toBe(false);
  });

  it('上游直接给 base64 数据时也收下,不当作失败,也不再多发一次下载', async () => {
    const png = makePng(1024, 1024);
    const f = fakeFetch(() => ({
      json: { data: [{ b64_json: Buffer.from(png).toString('base64'), size: '1024x1024' }] },
    }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: '一只猫' }, CALL_CTX);

    const outcome = res as { text: string; blobs?: Array<{ bytes: Uint8Array; mime: string; name?: string }> };
    expect(outcome.text).toContain('出了 1 张');
    expect(outcome.blobs).toHaveLength(1);
    expect(outcome.blobs?.[0].mime).toBe('image/png');
    expect(outcome.blobs?.[0].bytes.length).toBe(png.length);
    // 只发了一次请求:base64 形态不该再去找下载地址。
    expect(f.calls).toHaveLength(1);

    const index = await readGallery(scratchDir);
    expect(index.entries).toHaveLength(1);
    expect(index.entries[0].size).toBe('1024x1024');
  });

  it('落盘扩展名按实际字节判,不按请求里写的格式', async () => {
    const f = fakeFetch((call) => {
      if (call.url.startsWith('https://api.')) {
        return { json: { data: [{ url: 'https://cdn.example/1.jpg' }] } };
      }
      return { bytes: makePng(1024, 1024) };
    });
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler(
      { prompt: 'x', outputFormat: 'jpeg' },
      CALL_CTX,
    );
    const outcome = res as { text: string; blobs?: Array<{ mime: string; name?: string }> };
    expect(outcome.blobs?.[0].mime).toBe('image/png');
    expect(outcome.blobs?.[0].name).toMatch(/\.png$/);
  });

  it('上游既没给地址也没给数据时,如实说这一张没成', async () => {
    const f = fakeFetch(() => ({ json: { data: [{ size: '1024x1024' }] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: 'x' }, CALL_CTX);
    expect(String(res)).toContain('没成');
  });

  it('上游逐张失败时,如实说有几张没成', async () => {
    const f = fakeFetch(() => ({
      json: { data: [{ error: { code: '1026', message: 'blocked' } }] },
    }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: 'x' }, CALL_CTX);
    expect(String(res)).toContain('没成');
    expect(String(res)).toContain('内容安全');
  });

  it('上游报错时回执标成 tool failed', async () => {
    const f = fakeFetch(() => ({
      status: 401,
      json: { type: 'error', error: { type: 'authorized_error', message: 'login fail' } },
    }));
    const world = makeWorld({ key: 'bad', fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: 'x' }, CALL_CTX);
    expect(String(res)).toContain('[tool failed]');
  });

  it('style 是扩展自己的参数:拼进提示词,不是另设上游选项', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    await toolOf(world, 'minimax_draw').handler({ prompt: '一只猫', style: 'watercolor' }, CALL_CTX);
    const body = JSON.parse(f.calls[0].body) as Record<string, unknown>;
    expect(String(body.prompt)).toContain('watercolor painting');
    expect(String(body.prompt)).toContain('一只猫');
    expect(body.style).toBeUndefined();
  });

  it('给了参考图时走 edits 端点', async () => {
    const refPath = join(scratchDir, 'ref.png');
    writeFileSync(refPath, makePng(1024, 1024));
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    await toolOf(world, 'minimax_draw').handler({ prompt: 'x', referenceImages: [refPath] }, CALL_CTX);
    expect(f.calls[0].url).toContain('/v1/images/edits');
  });

  it('参考图边长太小要拦下,不发请求', async () => {
    const refPath = join(scratchDir, 'ref.png');
    writeFileSync(refPath, tinyPng());
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: 'x', referenceImages: [refPath] }, CALL_CTX);
    expect(String(res)).toContain('[bad input]');
    expect(f.calls).toHaveLength(0);
  });

  it('设置里的清晰度与比例会进请求', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f, cfg: { area: '2K', aspectRatio: '16:9' } });
    await toolOf(world, 'minimax_draw').handler({ prompt: 'x' }, CALL_CTX);
    const body = JSON.parse(f.calls[0].body) as Record<string, unknown>;
    expect(body.area).toBe('2K');
    expect(body.aspect_ratio).toBe('16:9');
  });

  it('设置是 auto 时不指定,两个字段都不发', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    await toolOf(world, 'minimax_draw').handler({ prompt: 'x' }, CALL_CTX);
    const body = JSON.parse(f.calls[0].body) as Record<string, unknown>;
    expect(body.area).toBeUndefined();
    expect(body.aspect_ratio).toBeUndefined();
  });

  it('调用时传了尺寸参数一律忽略,只按设置来', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f, cfg: { area: '2K', aspectRatio: '16:9' } });
    const res = await toolOf(world, 'minimax_draw').handler(
      { prompt: 'x', size: '1024x1024', aspectRatio: '9:16', area: '1K' },
      CALL_CTX,
    );
    expect(String(res)).not.toContain('[bad input]');
    const body = JSON.parse(f.calls[0].body) as Record<string, unknown>;
    expect(body.area).toBe('2K');
    expect(body.aspect_ratio).toBe('16:9');
    expect(body.size).toBeUndefined();
  });

  it('工具声明里没有尺寸参数:模型看不到,也就不会传', () => {
    const decl = MINIMAX_TOOL_DECLS[0];
    const props = decl.parameters.properties as Record<string, unknown>;
    expect(props.size).toBeUndefined();
    expect(props.area).toBeUndefined();
    expect(props.aspectRatio).toBeUndefined();
    expect(decl.description).toContain('fixed in the World settings');
  });

  it('base64 数据认不出图片时不落盘,如实说没成', async () => {
    const f = fakeFetch(() => ({ json: { data: [{ b64_json: 'bm90LWFuLWltYWdl' }] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: 'x' }, CALL_CTX);
    expect(String(res)).toContain('没成');
    expect(String(res)).toContain('不是能认出来的图片');
    const index = await readGallery(scratchDir);
    expect(index.entries).toHaveLength(0);
  });

  it('设置里的清晰度被改成非法值时拦下,不发请求', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f, cfg: { area: '8K' as never } });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: 'x' }, CALL_CTX);
    expect(String(res)).toContain('[bad input]');
    expect(String(res)).toContain('清晰度');
    expect(f.calls).toHaveLength(0);
  });

  it('设置里的比例被改成非法值时拦下,不发请求', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const world = makeWorld({ key: 'sk-test', fetchImpl: f, cfg: { aspectRatio: '10:1' } });
    const res = await toolOf(world, 'minimax_draw').handler({ prompt: 'x' }, CALL_CTX);
    expect(String(res)).toContain('[bad input]');
    expect(f.calls).toHaveLength(0);
  });

  it('minimax_list 列出生图记录;没有图时说明是空的', async () => {
    const world = makeWorld({ key: 'sk-test', fetchImpl: fakeFetch(() => ({ json: { data: [] } })) });
    const empty = await toolOf(world, 'minimax_list').handler({}, CALL_CTX);
    expect(String(empty)).toContain('空的');
  });

  it('密钥值经 storeSecret 写入,不进配置段', async () => {
    const world = makeWorld();
    await world.invoke('setup', 'setKey', ['sk-secret']);
    const state = (await world.invoke('setup', 'state', [])) as { keySet: boolean; keyEnv: string };
    expect(state.keySet).toBe(true);
    expect(state.keyEnv).toBe('MINIMAX_API_KEY');
  });

  it('空密钥与含空白的密钥都被拒', async () => {
    const world = makeWorld();
    await expect(world.invoke('setup', 'setKey', ['  '])).rejects.toThrow();
    await expect(world.invoke('setup', 'setKey', ['has space'])).rejects.toThrow();
  });

  it('清除密钥:从部署 .env 摘掉那一行,并从进程环境里删掉', async () => {
    const envPath = join(scratchDir, '.env');
    writeFileSync(envPath, 'OTHER=keepme\nMINIMAX_API_KEY=sk-old\n');
    process.env.MINIMAX_API_KEY = 'sk-old';
    const world = makeWorld();
    await world.invoke('setup', 'clearKey', []);
    const text = readFileSync(envPath, 'utf8');
    expect(text).toContain('OTHER=keepme');
    expect(text).not.toContain('MINIMAX_API_KEY');
    expect(process.env.MINIMAX_API_KEY).toBeUndefined();
  });

  it('环境提示词报当前模型', () => {
    const world = makeWorld({ cfg: { model: 'MiniMax-H3-Image-Highspeed' } });
    expect(world.envPromptVars()['minimax-image.model']).toBe('MiniMax-H3-Image-Highspeed');
  });

  it('WebUI 声明带密钥状态灯、配置组与提示词模板', () => {
    const world = makeWorld({ key: 'sk-test' });
    const decl = world.webUi('zh');
    expect(decl.lamps?.[0].state).toBe('online');
    expect(decl.config?.[0].id).toBe('world:minimax-image');
    expect(decl.promptDocs?.[0].role).toBe('envPrompt');
    expect(decl.promptDocs?.[0].path.endsWith('ENV_PROMPT.md')).toBe(true);
  });

  it('没配密钥时状态灯是 offline,工具照旧在', () => {
    const world = makeWorld();
    expect(world.webUi('zh').lamps?.[0].state).toBe('offline');
    expect(world.tools().map((t) => t.name)).toEqual(['minimax_draw', 'minimax_list']);
  });
});
