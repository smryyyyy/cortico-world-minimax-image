/**
 * 「快速配置」面板的浏览器侧测试。
 *
 * 盯住一个真实缺陷:保存密钥后页面仍显示「未配置」。
 * 根因是 setKey/clearKey 的返回值是 { ok: true } 而不是状态,早先直接拿去渲染,
 * keySet 变成 undefined。这里用假的 ctx/ui 真跑一遍 mount,验证保存、清除之后
 * 都重新读了一次 state,并且徽标跟着变。
 */
import { describe, it, expect, vi } from 'vitest';
import bundle from '../src/webui/client.ts';
import type { WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';

interface FakeEl {
  tag: string;
  cls: string;
  text: string;
  value: string;
  placeholder: string;
  disabled: boolean;
  inputType: string;
  options: Array<{ value: string; label: string }>;
  items: unknown[];
  onSelect?: (v: string) => void;
  onChange?: (v: string) => void;
  href: string;
  target: string;
  rel: string;
  kids: FakeEl[];
  onClick?: () => void;
  append(...nodes: FakeEl[]): void;
  replaceChildren(...nodes: FakeEl[]): void;
}

function el(tag = 'div', cls = '', text = ''): FakeEl {
  return {
    tag,
    cls,
    text,
    value: '',
    placeholder: '',
    disabled: false,
    inputType: '',
    options: [],
    items: [],
    href: '',
    target: '',
    rel: '',
    kids: [],
    append(...nodes) { this.kids.push(...nodes); },
    replaceChildren(...nodes) { this.kids = [...nodes]; },
  };
}

/** 深度遍历整棵假 DOM。 */
function* walk(node: FakeEl): Generator<FakeEl> {
  yield node;
  for (const k of node.kids) yield* walk(k);
}

function texts(root: FakeEl): string[] {
  const out: string[] = [];
  for (const n of walk(root)) if (n.text) out.push(n.text);
  return out;
}

function findByText(root: FakeEl, text: string): FakeEl | undefined {
  for (const n of walk(root)) if (n.text === text) return n;
  return undefined;
}

/** 按文本找全部匹配。页面上「保存」有两颗(地址一行、密钥一行),必须按位置挑。 */
function findAllByText(root: FakeEl, text: string): FakeEl[] {
  const out: FakeEl[] = [];
  for (const n of walk(root)) if (n.text === text) out.push(n);
  return out;
}

/** 服务端状态的假实现:密钥存在这个变量里,state 如实反映。 */
function makeCtx(testResult: { ok: boolean; message: string } = { ok: true, message: '连接正常' }) {
  let key = '';
  let area = 'auto';
  let ratio = 'auto';
  const calls: string[] = [];
  const configs: Array<Record<string, unknown>> = [];
  const toasts: Array<{ text: string; tone?: string }> = [];
  const root = el();
  let confirmAnswer = true;

  const ui = {
    h: (tag: string, cls?: string | null, text?: string | null) => el(tag, cls ?? '', text ?? ''),
    sheet: (o: { title: string; desc?: string }) => {
      const sheet = el('div', 'sheet');
      const body = el('div', 'sheet-body');
      sheet.append(body);
      sheet.kids.unshift(el('h3', '', o.title));
      const desc = o.desc ? el('p', 'sh-desc', o.desc) : null;
      if (desc) sheet.append(desc);
      return { el: sheet, body, note: el(), desc };
    },
    rowbar: () => el('div', 'rowbar'),
    button: (label: string, o?: { onClick?: () => void }) => {
      const b = el('button', 'btn', label);
      b.onClick = o?.onClick;
      return b;
    },
    input: (o?: { type?: string; cls?: string; onCommit?: () => void }) => {
      const i = el('input', o?.cls ?? '');
      i.inputType = o?.type ?? 'text';
      i.onClick = o?.onCommit;
      return i;
    },
    segmented: (items: unknown, o?: { onSelect?: (v: string) => void }) => {
      const s = el('div', 'segwrap');
      s.items = Array.isArray(items) ? [...items] : [];
      s.onSelect = o?.onSelect;
      return {
        el: s,
        value: '',
        setValue(v: string) { s.value = v; },
      };
    },
    select: (o?: { options?: readonly { value: string; label?: string }[]; onChange?: (v: string) => void }) => {
      const s = el('select', 'field');
      s.options = (o?.options ?? []).map((x) => ({ value: x.value, label: x.label ?? x.value }));
      s.onChange = o?.onChange;
      return s;
    },
    field: (label: string, control: FakeEl) => {
      const l = el('label', 'field', label);
      l.append(control);
      return l;
    },
    pill: (text: string) => el('span', 'pill', text),
    msgline: (text?: string, bad?: boolean) => el('div', bad ? 'msgline bad' : 'msgline', text ?? ''),
    toast: (text: string, tone?: string) => { toasts.push({ text, tone }); return { dispose() {} }; },
    confirm: async () => confirmAnswer,
    disable: (...els: Array<{ disabled: boolean }>) => {
      const before = els.map((e) => e.disabled);
      els.forEach((e) => { e.disabled = true; });
      return { dispose() { els.forEach((e, i) => { e.disabled = before[i] ?? false; }); } };
    },
  };

  const ctx = {
    root,
    ui,
    invoke: async (method: string, args: unknown[] = []) => {
      calls.push(method);
      if (method === 'state') {
        return {
          baseUrl: 'https://api.minimaxi.com',
          model: 'MiniMax-H3-Image',
          area: area,
          aspectRatio: ratio,
          keyEnv: 'MINIMAX_API_KEY',
          keySet: key !== '',
        };
      }
      if (method === 'setKey') { key = String(args[0] ?? ''); return { ok: true }; }
      if (method === 'clearKey') { key = ''; return { ok: true }; }
      if (method === 'test') return testResult;
      throw new Error(`没有叫 ${method} 的方法`);
    },
    setConfig: async (_group: string, values: Record<string, unknown>) => {
      configs.push(values);
      if ('worlds.minimax-image.area' in values) area = String(values['worlds.minimax-image.area']);
      if ('worlds.minimax-image.aspectRatio' in values) ratio = String(values['worlds.minimax-image.aspectRatio']);
      return 'ok';
    },
    refresh: async () => {},
  } as unknown as WebUiPanelContext;

  return {
    ctx,
    calls,
    toasts,
    configs,
    root,
    /** 找到密钥输入框:唯一的 password 输入。 */
    /** 密钥输入框:唯一的 password 输入(地址框也是 mono,别按 class 认)。 */
    keyInput: () => {
      for (const n of walk(root)) if (n.tag === 'input' && n.inputType === 'password') return n;
      throw new Error('没找到密钥输入框');
    },
    /** 密钥那一行的「保存」:地址那一行的排在前面,密钥的在后面。 */
    keySaveButton: () => {
      const all = findAllByText(root, '保存');
      if (all.length < 2) throw new Error(`应有地址、密钥两颗保存按钮,实际 ${all.length} 颗`);
      return all[1]!;
    },
    setConfirm: (v: boolean) => { confirmAnswer = v; },
  };
}

/** 等 mount 里那些没 await 的异步收尾跑完。 */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0));
}

describe('快速配置面板', () => {
  it('挂载后先读一次状态,没配密钥就显示未配置', async () => {
    const h = makeCtx();
    bundle.panels.setup!.mount(h.ctx);
    await settle();
    expect(h.calls).toEqual(['state']);
    expect(texts(h.root)).toContain('未配置');
    expect(texts(h.root)).not.toContain('已配置');
  });

  it('保存密钥后重新读状态,徽标变成已配置——这正是修的那个 bug', async () => {
    const h = makeCtx();
    bundle.panels.setup!.mount(h.ctx);
    await settle();

    h.keyInput().value = 'sk-new';
    h.keySaveButton().onClick!();
    await settle();

    // 关键:保存之后必须再读一次 state,不能拿 setKey 的 { ok: true } 当状态渲染。
    expect(h.calls).toEqual(['state', 'setKey', 'state']);
    expect(texts(h.root)).toContain('已配置');
    expect(texts(h.root)).not.toContain('未配置');
    expect(h.keyInput().value).toBe('');
  });

  it('清除密钥后重新读状态,徽标回到未配置', async () => {
    const h = makeCtx();
    bundle.panels.setup!.mount(h.ctx);
    await settle();
    h.keyInput().value = 'sk-new';
    h.keySaveButton().onClick!();
    await settle();

    findByText(h.root, '清除')!.onClick!();
    await settle();

    expect(h.calls).toEqual(['state', 'setKey', 'state', 'clearKey', 'state']);
    expect(texts(h.root)).toContain('未配置');
  });

  it('取消清除确认就什么都不做', async () => {
    const h = makeCtx();
    bundle.panels.setup!.mount(h.ctx);
    await settle();
    h.keyInput().value = 'sk-new';
    h.keySaveButton().onClick!();
    await settle();

    h.setConfirm(false);
    findByText(h.root, '清除')!.onClick!();
    await settle();

    expect(h.calls).toEqual(['state', 'setKey', 'state']);
  });

  it('测试连接按钮调 test 方法并把结果显示出来', async () => {
    const h = makeCtx({ ok: true, message: '连接正常:地址通、密钥被接受。' });
    bundle.panels.setup!.mount(h.ctx);
    await settle();

    findByText(h.root, '测试连接')!.onClick!();
    await settle();

    expect(h.calls).toContain('test');
    expect(texts(h.root)).toContain('连接正常:地址通、密钥被接受。');
  });

  it('测试连接失败时把结果显示成警示色', async () => {
    const h = makeCtx({ ok: false, message: '密钥不被接受(HTTP 401)。' });
    bundle.panels.setup!.mount(h.ctx);
    await settle();

    findByText(h.root, '测试连接')!.onClick!();
    await settle();

    const line = findByText(h.root, '密钥不被接受(HTTP 401)。')!;
    expect(line.cls).toContain('bad');
  });

  it('出图规格卡给出清晰度与比例两个控件,并把当前设置显示出来', async () => {
    const h = makeCtx();
    bundle.panels.setup!.mount(h.ctx);
    await settle();
    expect(texts(h.root)).toContain('出图规格');
    expect(texts(h.root)).toContain('清晰度');
    expect(texts(h.root)).toContain('画面比例');
    expect(texts(h.root).join('|')).toContain('这里选了就固定');
  });

  it('选清晰度会写进设置并重读状态', async () => {
    const h = makeCtx();
    bundle.panels.setup!.mount(h.ctx);
    await settle();

    // 清晰度分段器:页面上有两颗分段器(模型 2 项、清晰度 4 项),按选项数挑。
    const areaSeg = [...walk(h.root)].find((n) => n.cls === 'segwrap' && n.items.length === 4)!;
    areaSeg.onSelect!('4K');
    await settle();

    expect(h.configs).toEqual([{ 'worlds.minimax-image.area': '4K' }]);
    expect(h.calls).toEqual(['state', 'state']);
  });

  it('选画面比例会写进设置并重读状态', async () => {
    const h = makeCtx();
    bundle.panels.setup!.mount(h.ctx);
    await settle();

    const sel = [...walk(h.root)].find((n) => n.tag === 'select')!;
    expect(sel.options.map((o) => o.value)).toContain('16:9');
    sel.onChange!('16:9');
    await settle();

    expect(h.configs).toEqual([{ 'worlds.minimax-image.aspectRatio': '16:9' }]);
    expect(h.calls).toEqual(['state', 'state']);
  });

  it('测试连接卡上写明不生成图片、不计费', async () => {
    const h = makeCtx();
    bundle.panels.setup!.mount(h.ctx);
    await settle();
    expect(texts(h.root).join('|')).toContain('不计费');
  });
});
