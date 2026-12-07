/**
 * 假 fetch:不联网、不花钱。
 *
 * 记录每次请求的 URL、方法与请求体,按脚本给回应对应的响应。
 */

/** 一次被记下的请求。 */
export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

/** 假 fetch 的行为:按 URL 前缀匹配给回应。 */
export type FakeHandler = (call: RecordedCall) => FakeResponse | Promise<FakeResponse>;

/** 假响应。 */
export interface FakeResponse {
  status?: number;
  /** JSON 响应体。 */
  json?: unknown;
  /** 文本响应体。 */
  text?: string;
  /** 二进制响应体。 */
  bytes?: Uint8Array;
}

export interface FakeFetch {
  (input: string | URL | Request, init?: RequestInit): Promise<Response>;
  /** 被记下的请求。 */
  calls: RecordedCall[];
}

/** 造一个假 fetch。 */
export function fakeFetch(handler: FakeHandler): FakeFetch {
  const calls: RecordedCall[] = [];
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    const raw = init?.headers as Record<string, string> | undefined;
    if (raw) for (const [k, v] of Object.entries(raw)) headers[k.toLowerCase()] = v;
    const call: RecordedCall = {
      url,
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : '',
    };
    calls.push(call);
    const res = await handler(call);
    const status = res.status ?? 200;
    const body = res.bytes
      ? res.bytes
      : res.json !== undefined
        ? new TextEncoder().encode(JSON.stringify(res.json))
        : new TextEncoder().encode(res.text ?? '');
    // BodyInit 在 Node 侧没有全局名,从 Response 构造函数的形参类型借一个。
    return new Response(body as unknown as ConstructorParameters<typeof Response>[0], { status });
  };
  return Object.assign(impl, { calls }) as FakeFetch;
}

import { crc32, deflateSync } from 'node:zlib';

/** PNG 的一块:长度 + 类型 + 数据 + CRC。 */
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

/** 造一张真 PNG(纯色)。边长要过上游的 128–8192 校验。 */
export function makePng(width: number, height: number): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 位深
  ihdr[9] = 2; // 真彩色
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    raw[row] = 0; // 行过滤器
    for (let x = 0; x < width; x += 1) {
      const px = row + 1 + x * 3;
      raw[px] = 0x40;
      raw[px + 1] = 0x80;
      raw[px + 2] = 0xc0;
    }
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', ihdr),
      pngChunk('IDAT', deflateSync(raw)),
      pngChunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

/** 造一张最小合法 PNG(1x1,全透明)。 */
export function tinyPng(): Uint8Array {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82,
  ]);
}
