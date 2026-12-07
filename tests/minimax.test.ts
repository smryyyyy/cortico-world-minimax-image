import { describe, it, expect } from 'vitest';
import {
  MAX_N,
  MinimaxApiError,
  MinimaxInputError,
  buildRequestBody,
  callMinimax,
  describeApiError,
  describeItemError,
  readImageSize,
  requestPath,
  sniffMime,
  toDataUri,
  validateAspectRatio,
  validateCount,
  validatePrompt,
  validateReferenceImage,
  validateSize,
} from '../src/minimax.ts';
import { fakeFetch, tinyPng } from './helpers/fake-fetch.ts';

describe('请求体构造', () => {
  it('model、prompt、n、response_format 必带', () => {
    const body = buildRequestBody({ model: 'MiniMax-H3-Image', prompt: '一只猫', n: 1 });
    expect(body.model).toBe('MiniMax-H3-Image');
    expect(body.prompt).toBe('一只猫');
    expect(body.n).toBe(1);
    expect(body.response_format).toBe('url');
  });

  it('给了 size 就不再发 aspect_ratio 与 area(上游同时收到会 400)', () => {
    const body = buildRequestBody({
      model: 'MiniMax-H3-Image',
      prompt: 'x',
      n: 1,
      size: '1024x1024',
      aspectRatio: '16:9',
      area: '4K',
    });
    expect(body.size).toBe('1024x1024');
    expect(body.aspect_ratio).toBeUndefined();
    expect(body.area).toBeUndefined();
  });

  it('size 给 auto 时,aspect_ratio 与 area 照发', () => {
    const body = buildRequestBody({
      model: 'MiniMax-H3-Image',
      prompt: 'x',
      n: 1,
      size: 'auto',
      aspectRatio: '16:9',
      area: '2K',
    });
    expect(body.size).toBeUndefined();
    expect(body.aspect_ratio).toBe('16:9');
    expect(body.area).toBe('2K');
  });

  it('没给 size 时 aspect_ratio 与 area 各自可发', () => {
    const body = buildRequestBody({
      model: 'MiniMax-H3-Image',
      prompt: 'x',
      n: 2,
      aspectRatio: '16:9',
      area: '2K',
      outputFormat: 'png',
    });
    expect(body.aspect_ratio).toBe('16:9');
    expect(body.area).toBe('2K');
    expect(body.output_format).toBe('png');
    expect(body.size).toBeUndefined();
  });

  it('有参考图时走 edits 端点,没有走 generations', () => {
    const base = { model: 'MiniMax-H3-Image', prompt: 'x', n: 1 };
    expect(requestPath(base)).toBe('/v1/images/generations');
    expect(requestPath({ ...base, referenceImages: [{ bytes: tinyPng(), mime: 'image/png' }] })).toBe(
      '/v1/images/edits',
    );
  });

  it('参考图转成 data URI 放进 images', () => {
    const body = buildRequestBody({
      model: 'MiniMax-H3-Image',
      prompt: 'x',
      n: 1,
      referenceImages: [{ bytes: tinyPng(), mime: 'image/png' }],
    });
    const images = body.images as Array<{ image_url: string }>;
    expect(images).toHaveLength(1);
    expect(images[0].image_url.startsWith('data:image/png;base64,')).toBe(true);
  });
});

describe('参数校验', () => {
  it('尺寸须是 宽x高,且面积与长宽比在上游允许的范围内', () => {
    expect(validateSize('1024x1024')).toEqual({ width: 1024, height: 1024 });
    expect(() => validateSize('1024')).toThrow(MinimaxInputError);
    expect(() => validateSize('100x100')).toThrow(MinimaxInputError); // 面积太小
    expect(() => validateSize('5000x5000')).toThrow(MinimaxInputError); // 面积太大
    expect(() => validateSize('1024x8000')).toThrow(MinimaxInputError); // 比值超 3:1
    expect(() => validateSize('3200x1000')).toThrow(MinimaxInputError); // 3.2:1,超上游的 3:1
  });

  it('size 与 aspect_ratio 都接受 auto:交给上游自己定', () => {
    expect(validateSize('auto')).toBeNull();
    expect(() => validateAspectRatio('auto')).not.toThrow();
    expect(() => validateAspectRatio('AUTO')).not.toThrow();
  });

  it('宽高比须是 X:Y 且在 1:3–3:1 之间', () => {
    expect(() => validateAspectRatio('16:9')).not.toThrow();
    expect(() => validateAspectRatio('1:1')).not.toThrow();
    expect(() => validateAspectRatio('4:1')).toThrow(MinimaxInputError);
    expect(() => validateAspectRatio('1:4')).toThrow(MinimaxInputError);
    expect(() => validateAspectRatio('wide')).toThrow(MinimaxInputError);
    expect(() => validateAspectRatio('301:1')).toThrow(MinimaxInputError);
  });

  it('张数在 1–10 之间', () => {
    expect(() => validateCount(1)).not.toThrow();
    expect(() => validateCount(MAX_N)).not.toThrow();
    expect(() => validateCount(0)).toThrow(MinimaxInputError);
    expect(() => validateCount(11)).toThrow(MinimaxInputError);
    expect(() => validateCount(1.5)).toThrow(MinimaxInputError);
  });

  it('提示词不能空,长度不超过 32000', () => {
    expect(() => validatePrompt('一只猫')).not.toThrow();
    expect(() => validatePrompt('   ')).toThrow(MinimaxInputError);
    expect(() => validatePrompt('x'.repeat(32000))).not.toThrow();
    expect(() => validatePrompt('x'.repeat(32001))).toThrow(MinimaxInputError);
  });
});

describe('图片识别', () => {
  it('从魔术字节认 PNG', () => {
    expect(sniffMime(tinyPng())).toBe('image/png');
  });

  it('认出 PNG 的边长', () => {
    expect(readImageSize(tinyPng(), 'image/png')).toEqual({ width: 1, height: 1 });
  });

  it('认不出的格式给 null', () => {
    expect(sniffMime(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeNull();
  });

  it('参考图边长不足 128 像素要报错', () => {
    expect(() => validateReferenceImage(tinyPng(), 'tiny.png')).toThrow(MinimaxInputError);
  });

  it('data URI 的格式是小写的', () => {
    expect(toDataUri(tinyPng(), 'image/png').startsWith('data:image/png;base64,')).toBe(true);
  });
});

describe('错误翻译', () => {
  it('错误信封翻成人话', () => {
    const msg = describeApiError(401, {
      type: 'error',
      error: { type: 'authorized_error', message: 'login fail: Please carry the API secret key' },
    }, '');
    expect(msg).toContain('login fail');
    expect(msg).toContain('authorized_error');
  });

  it('没有信封时给出状态码与正文片段', () => {
    expect(describeApiError(500, null, 'oops  boom')).toContain('500');
    expect(describeApiError(500, null, 'oops  boom')).toContain('oops boom');
  });

  it('逐张图片的错误码翻成人话', () => {
    expect(describeItemError('1026', 'x')).toContain('内容安全');
    expect(describeItemError('1008', 'x')).toContain('余额不足');
    expect(describeItemError(undefined, '自定义原因')).toContain('自定义原因');
  });
});

describe('调用上游', () => {
  const spec = { model: 'MiniMax-H3-Image', prompt: '一只猫', n: 1 };

  it('Bearer 鉴权 + 正确路径', async () => {
    const f = fakeFetch(() => ({ json: { data: [{ url: 'https://x/1.jpg' }] } }));
    await callMinimax({ baseUrl: 'https://api.minimaxi.com', apiKey: 'sk-test', spec, fetchImpl: f });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].url).toBe('https://api.minimaxi.com/v1/images/generations');
    expect(f.calls[0].headers.authorization).toBe('Bearer sk-test');
  });

  it('baseUrl 末尾的斜杠不产生双斜杠', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    await callMinimax({ baseUrl: 'https://api.minimaxi.com/', apiKey: 'k', spec, fetchImpl: f });
    expect(f.calls[0].url).toBe('https://api.minimaxi.com/v1/images/generations');
  });

  it('非 2xx 抛 MinimaxApiError,并带上游的说明', async () => {
    const f = fakeFetch(() => ({
      status: 401,
      json: { type: 'error', error: { type: 'authorized_error', message: 'login fail' } },
    }));
    await expect(callMinimax({ baseUrl: 'https://api.minimaxi.com', apiKey: 'bad', spec, fetchImpl: f })).rejects.toThrow(
      MinimaxApiError,
    );
  });

  it('逐张失败的响应照样返回,由调用方逐项判断', async () => {
    const f = fakeFetch(() => ({
      json: { data: [{ url: 'https://x/1.jpg' }, { error: { code: '1026', message: 'blocked' } }] },
    }));
    const res = await callMinimax({ baseUrl: 'https://api.minimaxi.com', apiKey: 'k', spec, fetchImpl: f });
    expect(res.data).toHaveLength(2);
    expect(res.data?.[0].url).toBe('https://x/1.jpg');
    expect(res.data?.[1].error?.code).toBe('1026');
  });

  it('上游不幂等:被中断后绝不自动重试,只发一次', async () => {
    const controller = new AbortController();
    let calls = 0;
    const f = (async (_input: string | URL, init?: RequestInit) => {
      calls += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    }) as unknown as typeof fetch;
    setTimeout(() => controller.abort(), 20);
    await expect(
      callMinimax({
        baseUrl: 'https://api.minimaxi.com',
        apiKey: 'k',
        spec,
        signal: controller.signal,
        fetchImpl: f,
      }),
    ).rejects.toThrow(MinimaxApiError);
    expect(calls).toBe(1);
  });

  it('被中断时的提示里写明上游可能仍会计费', async () => {
    const controller = new AbortController();
    const f = (async (_input: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      })) as unknown as typeof fetch;
    setTimeout(() => controller.abort(), 20);
    await expect(
      callMinimax({
        baseUrl: 'https://api.minimaxi.com',
        apiKey: 'k',
        spec,
        signal: controller.signal,
        fetchImpl: f,
      }),
    ).rejects.toThrow(/计费/);
  });

  it('客户端超时不得低于 600 秒:给的更短也不提前掐断', async () => {
    const f = fakeFetch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { json: { data: [] } };
    });
    const res = await callMinimax({
      baseUrl: 'https://api.minimaxi.com',
      apiKey: 'k',
      spec,
      timeoutMs: 10,
      fetchImpl: f,
    });
    expect(res.data).toEqual([]);
  });
});
