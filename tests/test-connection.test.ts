/**
 * 「测试连接」面板方法的测试。
 *
 * 探测打的是 GET /v1/models,只验鉴权、不生成图片、不计费。这里用假 fetch 覆盖每一种回应,
 * 特别盯住「HTTP 200 里包着失败」这种形态——只看状态码会把它当成成功。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MINIMAX_IMAGE_DEFAULTS, type MinimaxImageConfigSection } from '../src/config.ts';
import { MinimaxImageWorld } from '../src/world.ts';
import { fakeFetch } from './helpers/fake-fetch.ts';

let scratchDir: string;
beforeEach(() => {
  scratchDir = mkdtempSync(join(tmpdir(), 'minimax-probe-'));
});
afterEach(() => rmSync(scratchDir, { recursive: true, force: true }));

function makeWorld(opts: { key?: string; fetchImpl?: typeof fetch; cfg?: Partial<MinimaxImageConfigSection> } = {}) {
  const secrets = new Map<string, string>();
  if (opts.key) secrets.set(MINIMAX_IMAGE_DEFAULTS.secretEnv, opts.key);
  return new MinimaxImageWorld({
    cfg: { ...MINIMAX_IMAGE_DEFAULTS, ...opts.cfg },
    timezone: 'Asia/Shanghai',
    dataDir: scratchDir,
    botDir: scratchDir,
    secret: (name) => secrets.get(name) ?? '',
    storeSecret: (name, value) => { secrets.set(name, value); },
    fetchImpl: opts.fetchImpl,
  });
}

/** 调面板的 test 方法。 */
async function probe(world: MinimaxImageWorld) {
  return (await world.invoke('setup', 'test', [])) as { ok: boolean; message: string };
}

describe('测试连接', () => {
  it('没配密钥时直接说没配,不联网', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    const res = await probe(makeWorld({ fetchImpl: f }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain('还没配密钥');
    expect(f.calls).toHaveLength(0);
  });

  it('地址通、密钥被接受就说正常;打的是 GET /v1/models 且带 Bearer', async () => {
    const f = fakeFetch(() => ({ json: { object: 'list', data: [{ id: 'MiniMax-M3' }] } }));
    const res = await probe(makeWorld({ key: 'sk-test', fetchImpl: f }));
    expect(res.ok).toBe(true);
    expect(res.message).toContain('连接正常');
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe('https://api.minimaxi.com/v1/models');
    expect(f.calls[0]!.method).toBe('GET');
    expect(f.calls[0]!.headers.authorization).toBe('Bearer sk-test');
    // 探测不发请求体:它不是生图请求。
    expect(f.calls[0]!.body).toBe('');
  });

  it('接口地址末尾多带斜杠也能拼对', async () => {
    const f = fakeFetch(() => ({ json: { data: [] } }));
    await probe(makeWorld({ key: 'sk-test', fetchImpl: f, cfg: { baseUrl: 'https://api.minimax.io/' } }));
    expect(f.calls[0]!.url).toBe('https://api.minimax.io/v1/models');
  });

  it('401 说密钥不被接受,并提醒国内站与国际站不能混用', async () => {
    const f = fakeFetch(() => ({ status: 401, json: { type: 'error', error: { message: 'login fail' } } }));
    const res = await probe(makeWorld({ key: 'sk-bad', fetchImpl: f }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain('401');
    expect(res.message).toContain('api.minimax.io');
  });

  it('404 说地址可能填错了', async () => {
    const f = fakeFetch(() => ({ status: 404, text: 'Not Found' }));
    const res = await probe(makeWorld({ key: 'sk-test', fetchImpl: f, cfg: { baseUrl: 'https://example.com' } }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain('404');
  });

  it('HTTP 200 里包着 base_resp 失败时不能当成功', async () => {
    const f = fakeFetch(() => ({
      status: 200,
      json: { base_resp: { status_code: 1004, status_msg: 'token not match group' } },
    }));
    const res = await probe(makeWorld({ key: 'sk-bad', fetchImpl: f }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain('1004');
    expect(res.message).toContain('密钥有问题');
  });

  it('余额不足的错误码给出对应提示', async () => {
    const f = fakeFetch(() => ({ status: 200, json: { base_resp: { status_code: 1008, status_msg: 'insufficient balance' } } }));
    const res = await probe(makeWorld({ key: 'sk-test', fetchImpl: f }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain('余额不足');
  });

  it('返回的不是 JSON 就说这个地址可能不是官方接口', async () => {
    const f = fakeFetch(() => ({ status: 200, text: '<html>hello</html>' }));
    const res = await probe(makeWorld({ key: 'sk-test', fetchImpl: f }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain('不是 JSON');
  });

  it('连不上时如实说连不上,不重试', async () => {
    let n = 0;
    const f = fakeFetch(() => {
      n += 1;
      throw new Error('ECONNREFUSED');
    });
    const res = await probe(makeWorld({ key: 'sk-test', fetchImpl: f }));
    expect(res.ok).toBe(false);
    expect(res.message).toContain('连不上');
    expect(n).toBe(1);
  });

  it('每次探测只发一次请求:探测不做重试', async () => {
    const f = fakeFetch(() => ({ status: 500, text: 'boom' }));
    const res = await probe(makeWorld({ key: 'sk-test', fetchImpl: f }));
    expect(res.ok).toBe(false);
    expect(f.calls).toHaveLength(1);
  });

  it('面板声明里没有把 test 放进 getMethods:探测不是只读方法', () => {
    const decl = makeWorld({}).webUi('zh');
    const panel = decl.panels?.find((p) => p.id === 'setup');
    expect(panel?.getMethods).toEqual(['state']);
  });
});
