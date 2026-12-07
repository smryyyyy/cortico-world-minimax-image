/**
 * MiniMax-H3-Image 客户端。
 *
 * 两个端点:
 *   POST {baseUrl}/v1/images/generations  文生图
 *   POST {baseUrl}/v1/images/edits         图生图(1–16 张参考图)
 *
 * 两条硬约束(来自官方文档):
 *   1. 服务端最长等 600 秒,客户端超时不得低于 600 秒。
 *   2. 请求**非幂等**:发出后即使客户端超时或断开,服务端仍会完成生成并对成功的图片计费;
 *      重试会重新生成并重复计费。所以这里**从不自动重试**。
 */
import { readFile } from 'node:fs/promises';

/** 官方建议的客户端超时下限(毫秒)。 */
export const MIN_TIMEOUT_MS = 600_000;

/** 单张参考图与整份请求体的体积上限(字节)。 */
export const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
export const MAX_REQUEST_BYTES = 64 * 1024 * 1024;

/** 参考图的边长与长宽比上限。 */
export const MIN_EDGE = 128;
export const MAX_EDGE = 8192;
export const MAX_ASPECT = 4;

/** 输出尺寸的长宽比上限:上游要求 1:3–3:1(含边界)。 */
export const MAX_SIZE_ASPECT = 3;

/**
 * `auto` 的判定。 `size` 与 `aspect_ratio` 都接受它:
 * 交给上游按提示词内容自己定。
 */
export function isAuto(value: string | undefined): boolean {
  return !!value && value.trim().toLowerCase() === 'auto';
}

/** 面积档位。 */
export const AREA_LEVELS = ['1K', '2K', '4K'] as const;
export type AreaLevel = (typeof AREA_LEVELS)[number];

/** 输出格式。 */
export const OUTPUT_FORMATS = ['jpeg', 'png', 'webp'] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

/** 上游支持的模型。 */
export const MODELS = ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'] as const;

/** 单次请求最多生成几张。 */
export const MAX_N = 10;

/** 一张图在响应里的样子。成功时带 `url` 或 `b64_json`,失败时只带 `error`。 */
export interface MinimaxImageItem {
  url?: string;
  b64_json?: string;
  size?: string;
  revised_prompt?: string;
  error?: { code?: string; message?: string };
}

/** 成功响应。 `data` 始终有 n 项,逐项看有没有 `error`。 */
export interface MinimaxResponse {
  created?: number;
  data?: MinimaxImageItem[];
  output_format?: string;
  request_id?: string;
  usage?: Record<string, unknown>;
}

/** 上游返回的错误信封。 */
export interface MinimaxErrorBody {
  type?: string;
  error?: { type?: string; message?: string; http_code?: string };
  request_id?: string;
}

/** 一次生成请求的参数。 */
export interface MinimaxRequestSpec {
  model: string;
  prompt: string;
  /** 生成张数,1–10。 */
  n: number;
  /** 宽x高。与 `aspectRatio`/`area` 互斥:给了它就不发那两个。 */
  size?: string;
  /** 宽高比,形如 `16:9`。 */
  aspectRatio?: string;
  /** 面积档位。`auto` = 不指定,交给上游默认。 */
  area?: AreaLevel | 'auto';
  /** 输出格式。 */
  outputFormat?: OutputFormat;
  /** 参考图(本地文件的字节)。给了就走图生图端点。 */
  referenceImages?: { bytes: Uint8Array; mime: string; name?: string }[];
}

/** 校验失败:参数或本地文件不合规,不发请求。 */
export class MinimaxInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MinimaxInputError';
  }
}

/** 上游调用失败:HTTP 错误、错误信封或网络问题。 */
export class MinimaxApiError extends Error {
  readonly status: number;
  readonly body: string;
  constructor(message: string, status: number, body = '') {
    super(message);
    this.name = 'MinimaxApiError';
    this.status = status;
    this.body = body;
  }
}

/**
 * 校验输出尺寸。
 *
 * 两种形态:
 *   `宽x高` —— 具体像素。面积须在 655,360–20,000,000 之间,长宽比在 1:3–3:1(含边界)。
 *   `auto` —— 交给上游按 `aspect_ratio` 与 `area` 定;返回 null 表示"没给具体尺寸"。
 */
export function validateSize(size: string): { width: number; height: number } | null {
  const text = size.trim();
  if (text.toLowerCase() === 'auto') return null;
  const m = /^(\d{2,5})x(\d{2,5})$/.exec(text);
  if (!m) throw new MinimaxInputError(`尺寸要写成 宽x高(例如 1024x1024)或 auto,收到的是「${size}」`);
  const width = Number(m[1]);
  const height = Number(m[2]);
  if (width <= 0 || height <= 0) throw new MinimaxInputError(`尺寸必须是正整数,收到的是「${size}」`);
  const area = width * height;
  if (area < 655_360 || area > 20_000_000) {
    throw new MinimaxInputError(`尺寸 ${width}x${height} 的面积是 ${area} 像素,超出上游允许的 655,360–20,000,000 范围`);
  }
  const ratio = Math.max(width, height) / Math.min(width, height);
  if (ratio > MAX_SIZE_ASPECT) {
    throw new MinimaxInputError(`尺寸 ${width}x${height} 的长宽比是 ${ratio.toFixed(2)}:1,超过上游允许的 ${MAX_SIZE_ASPECT}:1`);
  }
  return { width, height };
}

/**
 * 校验宽高比 `X:Y`。X、Y 是 1–300 的整数,比值在 1:3–3:1 之间(含边界)。
 *
 * `auto` 也合法:让上游按提示词内容自己定比例。
 */
export function validateAspectRatio(ratio: string): void {
  const text = ratio.trim();
  if (text.toLowerCase() === 'auto') return;
  const m = /^(\d{1,3}):(\d{1,3})$/.exec(text);
  if (!m) throw new MinimaxInputError(`宽高比要写成 X:Y(例如 16:9)或 auto,收到的是「${ratio}」`);
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a < 1 || b < 1 || a > 300 || b > 300) {
    throw new MinimaxInputError(`宽高比的两边须是 1–300 的整数,收到的是「${ratio}」`);
  }
  const value = a / b;
  if (value > 3 || value < 1 / 3) {
    throw new MinimaxInputError(`宽高比 ${ratio} 超出上游允许的 1:3–3:1 范围`);
  }
}

/** 校验张数。 */
export function validateCount(n: number): void {
  if (!Number.isInteger(n) || n < 1 || n > MAX_N) {
    throw new MinimaxInputError(`张数须是 1–${MAX_N} 的整数,收到的是 ${n}`);
  }
}

/** 校验提示词长度(上游上限 32000 字符)。 */
export function validatePrompt(prompt: string): void {
  const text = prompt.trim();
  if (!text) throw new MinimaxInputError('提示词不能为空');
  if (text.length > 32_000) {
    throw new MinimaxInputError(`提示词 ${text.length} 字,超过上游上限 32000 字`);
  }
}

/** 从魔术字节认图片格式;认不出来给 null。 */
export function sniffMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
      && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  // HEIC/HEIF:ftyp 盒,brand 在偏移 8。
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand.startsWith('hei') || brand.startsWith('hev') || brand.startsWith('mif1') || brand.startsWith('msf1')) {
      return 'image/heic';
    }
  }
  return null;
}

/** 从图片头读边长;读不出给 null。 */
export function readImageSize(bytes: Uint8Array, mime: string): { width: number; height: number } | null {
  try {
    if (mime === 'image/png' && bytes.length >= 24) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: dv.getUint32(16), height: dv.getUint32(20) };
    }
    if (mime === 'image/jpeg') {
      let off = 2;
      while (off + 9 < bytes.length) {
        if (bytes[off] !== 0xff) { off += 1; continue; }
        const marker = bytes[off + 1];
        // SOF0..SOF15,跳过 DHT(C4)/JPG(C8)/DAC(CC)。
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          return { height: dv.getUint16(off + 5), width: dv.getUint16(off + 7) };
        }
        const len = (bytes[off + 2] << 8) | bytes[off + 3];
        off += 2 + len;
      }
      return null;
    }
    if (mime === 'image/webp' && bytes.length >= 30) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const fourcc = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
      if (fourcc === 'VP8 ') {
        return { width: dv.getUint16(26) & 0x3fff, height: dv.getUint16(28) & 0x3fff };
      }
      if (fourcc === 'VP8L') {
        const bits = dv.getUint32(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
      if (fourcc === 'VP8X') {
        const w = bytes[24] | (bytes[25] << 8) | (bytes[26] << 16);
        const h = bytes[27] | (bytes[28] << 8) | (bytes[29] << 16);
        return { width: w + 1, height: h + 1 };
      }
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

/** 校验一张参考图:格式、体积、边长、长宽比。 */
export function validateReferenceImage(bytes: Uint8Array, name: string): string {
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new MinimaxInputError(`参考图 ${name} 有 ${(bytes.length / 1024 / 1024).toFixed(1)} MiB,超过上游上限 64 MiB`);
  }
  const mime = sniffMime(bytes);
  if (!mime) {
    throw new MinimaxInputError(`参考图 ${name} 的格式认不出来;上游只收 JPG、PNG、WEBP、HEIC、HEIF`);
  }
  if (mime === 'image/heic') {
    // HEIC 的边长在 meta 盒里,这里不解析,交给上游校验。
    return mime;
  }
  const size = readImageSize(bytes, mime);
  if (!size) {
    throw new MinimaxInputError(`参考图 ${name} 的尺寸读不出来,不能确认它在 ${MIN_EDGE}–${MAX_EDGE} 像素之间`);
  }
  if (size.width < MIN_EDGE || size.height < MIN_EDGE || size.width > MAX_EDGE || size.height > MAX_EDGE) {
    throw new MinimaxInputError(
      `参考图 ${name} 是 ${size.width}x${size.height},边长须在 ${MIN_EDGE}–${MAX_EDGE} 像素之间`,
    );
  }
  const ratio = Math.max(size.width, size.height) / Math.min(size.width, size.height);
  if (ratio > MAX_ASPECT) {
    throw new MinimaxInputError(`参考图 ${name} 的长宽比是 ${ratio.toFixed(2)}:1,超过上游允许的 ${MAX_ASPECT}:1`);
  }
  return mime;
}

/** 参考图转成上游要的 data URI。 */
export function toDataUri(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

/**
 * 构造请求体。
 *
 * `size` 与 `aspectRatio`/`area` 互斥:给了 `size` 就不发那两个(上游同时收到会报 400)。
 */
export function buildRequestBody(spec: MinimaxRequestSpec): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: spec.model,
    prompt: spec.prompt,
    n: spec.n,
    response_format: 'url',
  };
  if (spec.outputFormat) body.output_format = spec.outputFormat;
  // `size` 给具体宽高时,不能再给 aspect_ratio / area(上游同时收到会 400);
  // `size` 省略或给 auto 时,宽高由 aspect_ratio 与 area 决定。
  if (spec.size && !isAuto(spec.size)) {
    validateSize(spec.size);
    body.size = spec.size.trim();
  } else {
    // `auto` 表示"不指定":这两个字段都不发,让上游走自己的默认。
    if (spec.aspectRatio && !isAuto(spec.aspectRatio)) {
      validateAspectRatio(spec.aspectRatio);
      body.aspect_ratio = spec.aspectRatio.trim();
    }
    if (spec.area && !isAuto(spec.area)) body.area = spec.area;
  }
  if (spec.referenceImages?.length) {
    body.images = spec.referenceImages.map((img) => ({ image_url: toDataUri(img.bytes, img.mime) }));
  }
  return body;
}

/** 请求的路径:有参考图走 edits,没有走 generations。 */
export function requestPath(spec: MinimaxRequestSpec): string {
  return spec.referenceImages?.length ? '/v1/images/edits' : '/v1/images/generations';
}

/** 把上游的错误信封翻成人话。 */
export function describeApiError(status: number, parsed: MinimaxErrorBody | null, raw: string): string {
  const msg = parsed?.error?.message?.trim();
  const type = parsed?.error?.type?.trim();
  if (msg) return type ? `${msg}(${type})` : msg;
  if (type) return `上游返回 ${type}(HTTP ${status})`;
  const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 200);
  return snippet ? `上游返回 HTTP ${status}:${snippet}` : `上游返回 HTTP ${status}`;
}

/** 逐张图片的错误码翻成人话。 */
export function describeItemError(code: string | undefined, message: string | undefined): string {
  const map: Record<string, string> = {
    '1000': '生成失败',
    '1001': '上游超时',
    '1002': '触发限流',
    '1004': '账号鉴权失败',
    '1008': '余额不足',
    '1026': '提示词没通过内容安全检查',
    '1027': '生成结果没通过内容安全检查',
    '2013': '参数不合法',
    '2049': 'API Key 无效',
  };
  const known = code ? map[code] : undefined;
  const text = known ?? (message ?? '未知原因');
  return code ? `${text}(${code})` : text;
}

/** 调用上游。**只发一次,不重试**——上游非幂等,重试会重复计费。 */
export async function callMinimax(opts: {
  baseUrl: string;
  apiKey: string;
  spec: MinimaxRequestSpec;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<MinimaxResponse> {
  const timeoutMs = Math.max(opts.timeoutMs ?? MIN_TIMEOUT_MS, MIN_TIMEOUT_MS);
  const doFetch = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl.trim().replace(/\/+$/, '');
  const url = `${base}${requestPath(opts.spec)}`;
  const body = buildRequestBody(opts.spec);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onAbort = (): void => controller.abort(opts.signal?.reason);
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  let res: Response;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    const aborted = controller.signal.aborted;
    if (aborted) {
      throw new MinimaxApiError(
        `请求被中断或超时(${Math.round(timeoutMs / 1000)} 秒)。注意:上游不幂等,这次生成很可能仍会完成并计费,不要直接重试。`,
        0,
      );
    }
    throw new MinimaxApiError(`连不上 ${url}:${err instanceof Error ? err.message : String(err)}`, 0);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }

  const raw = await res.text();
  let parsed: MinimaxErrorBody | null = null;
  try {
    parsed = JSON.parse(raw) as MinimaxErrorBody;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    throw new MinimaxApiError(describeApiError(res.status, parsed, raw), res.status, raw);
  }

  const payload = parsed as unknown as MinimaxResponse | null;
  if (!payload || typeof payload !== 'object') {
    throw new MinimaxApiError(`上游返回的不是 JSON:${raw.slice(0, 200)}`, res.status, raw);
  }
  if (!Array.isArray(payload.data)) {
    const err = (parsed as MinimaxErrorBody | null)?.error;
    if (err) throw new MinimaxApiError(describeApiError(res.status, parsed, raw), res.status, raw);
    throw new MinimaxApiError(`上游响应里没有 data 数组:${raw.slice(0, 200)}`, res.status, raw);
  }
  return payload;
}

/** 读一张本地参考图并校验。 */
export async function loadReferenceImage(path: string): Promise<{ bytes: Uint8Array; mime: string; name: string }> {
  let bytes: Uint8Array;
  try {
    const buf = await readFile(path);
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } catch (err) {
    throw new MinimaxInputError(`参考图 ${path} 读不出来:${err instanceof Error ? err.message : String(err)}`);
  }
  const name = path.split(/[\\/]/).pop() || path;
  const mime = validateReferenceImage(bytes, name);
  return { bytes, mime, name };
}
