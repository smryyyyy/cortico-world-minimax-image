/**
 * MiniMax 生图的「快速配置」页签:填接口地址、选模型、填密钥、清除密钥。
 *
 * 密钥值经 `setKey` 写进部署 .env,页面只拿得到"配没配"这一个布尔值。
 * 与外界唯一的依赖是 `client-panel.ts` 里的**类型**;数据面走 `ctx.invoke`。
 */
import type { WebUiClientBundle, WebUiPanel, WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';

/** 服务端 `setup.state` 的返回形状。 */
interface SetupState {
  baseUrl: string;
  model: string;
  area: string;
  aspectRatio: string;
  keyEnv: string;
  keySet: boolean;
}

const CONFIG_GROUP = 'world:minimax-image';
const BASE_URL_KEY = 'worlds.minimax-image.baseUrl';
const MODEL_KEY = 'worlds.minimax-image.model';
const AREA_KEY = 'worlds.minimax-image.area';
const RATIO_KEY = 'worlds.minimax-image.aspectRatio';

const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const setupPanel: WebUiPanel = {
  mount(ctx: WebUiPanelContext) {
    const { ui, root } = ctx;
    let state: SetupState | null = null;

    // ------------------------------------------------------------ 地址
    const address = ui.sheet({ title: '接口地址', desc: '国内站 api.minimaxi.com,国际站 api.minimax.io。' });
    const urlInput = ui.input({ cls: 'mono grow', onCommit: () => void saveUrl() });
    const urlSave = ui.button('保存', { size: 'sm', onClick: () => void saveUrl() });
    const urlRow = ui.rowbar();
    urlRow.append(urlInput, urlSave);
    address.body.append(urlRow);

    // ------------------------------------------------------------ 模型
    const model = ui.sheet({ title: '模型', desc: 'Highspeed 与标准版参数相同,只是更快。' });
    const modelSeg = ui.segmented(
      [
        { value: 'MiniMax-H3-Image', label: '标准' },
        { value: 'MiniMax-H3-Image-Highspeed', label: 'Highspeed' },
      ],
      { onSelect: (v) => void saveModel(v) },
    );
    model.body.append(modelSeg.el);

    // ------------------------------------------------------------ 出图规格
    // 这里选了就固定:工具调用里再传清晰度或比例一律忽略。
    const output = ui.sheet({
      title: '出图规格',
      desc: '这里选了就固定,画图时不再接受别的清晰度或比例。auto 表示不指定,交给上游自己定。',
    });
    const areaSeg = ui.segmented(
      [
        { value: 'auto', label: '跟随上游' },
        { value: '1K', label: '1K' },
        { value: '2K', label: '2K' },
        { value: '4K', label: '4K' },
      ],
      { onSelect: (v) => void saveArea(v) },
    );
    const ratioSelect = ui.select({
      options: [
        { value: 'auto', label: '跟随上游' },
        { value: '1:1', label: '1:1 方图' },
        { value: '16:9', label: '16:9 横图' },
        { value: '9:16', label: '9:16 竖图' },
        { value: '4:3', label: '4:3' },
        { value: '3:4', label: '3:4' },
        { value: '3:2', label: '3:2' },
        { value: '2:3', label: '2:3' },
      ],
      onChange: (v) => void saveRatio(v),
    });
    output.body.append(ui.field('清晰度', areaSeg.el), ui.field('画面比例', ratioSelect));

    // ------------------------------------------------------------ 密钥
    const keys = ui.sheet({ title: '密钥', desc: '密钥值写进部署 .env,仅本人可读;这个页面只显示有没有配。' });
    const status = ui.h('div', 'rowbar');
    const input = ui.input({ type: 'password', cls: 'mono grow', onCommit: () => void saveKey() });
    const save = ui.button('保存', { size: 'sm', variant: 'primary', onClick: () => void saveKey() });
    const link = ui.h('a', '', '去 MiniMax 控制台取密钥');
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.href = 'https://platform.minimaxi.com/user-center/basic-information/interface-key';
    const editRow = ui.rowbar();
    editRow.append(input, save, link);
    keys.body.append(status, editRow);

    // ------------------------------------------------------------ 连接测试
    // 只打 GET /v1/models 验鉴权,不生成图片、不计费,所以可以放心反复点。
    const probe = ui.sheet({
      title: '连接测试',
      desc: '只验证接口地址与密钥,不生成图片、不计费。',
    });
    const probeBtn = ui.button('测试连接', { size: 'sm', onClick: () => void testConnection() });
    const probeOut = ui.h('div', '');
    const probeRow = ui.rowbar();
    probeRow.append(probeBtn);
    probe.body.append(probeRow, probeOut);

    root.append(address.el, model.el, output.el, keys.el, probe.el);

    function render(next: SetupState): void {
      state = next;
      urlInput.value = next.baseUrl;
      modelSeg.setValue(next.model);
      areaSeg.setValue(next.area);
      ratioSelect.value = next.aspectRatio;
      const clear = ui.button('清除', { size: 'sm', variant: 'danger', onClick: () => void clearKey() });
      status.replaceChildren(
        ui.pill(next.keySet ? '已配置' : '未配置', next.keySet ? 'on' : 'off'),
        ui.h('span', 'mono', next.keyEnv),
        ui.h('span', 'grow'),
        clear,
      );
      input.placeholder = next.keySet ? '已配置,输入新值可替换' : '粘贴 MiniMax API Key';
    }

    /** 重新读一遍服务端状态并渲染。保存密钥、清除密钥之后**必须**走它。 */
    async function reload(): Promise<boolean> {
      try {
        render(await ctx.invoke<SetupState>('state'));
        void ctx.refresh();
        return true;
      } catch (err) {
        ui.toast(errText(err), 'bad');
        return false;
      }
    }

    /**
     * 发一个不返回状态的动作(setKey / clearKey)。
     *
     * 这些方法的返回值是 `{ ok: true }`,**不是**状态——早先把它直接丢给 render(),
     * keySet 变成 undefined,页面就停在「未配置」上了。动作之后一律 reload() 重读。
     */
    async function act(method: string, args: unknown[] = []): Promise<boolean> {
      try {
        await ctx.invoke(method, args);
        return true;
      } catch (err) {
        ui.toast(errText(err), 'bad');
        return false;
      }
    }

    async function saveUrl(): Promise<void> {
      if (!state) return;
      const value = urlInput.value.trim();
      if (value && !/^https:\/\/[^/\s]/i.test(value)) {
        ui.toast('接口地址要写成 https:// 开头', 'bad');
        return;
      }
      const off = ui.disable(urlSave, urlInput);
      try {
        await ctx.setConfig(CONFIG_GROUP, { [BASE_URL_KEY]: value });
        await reload();
        ui.toast('地址已保存');
      } catch (err) {
        ui.toast(errText(err), 'bad');
      }
      off.dispose();
    }

    async function saveModel(value: string): Promise<void> {
      try {
        await ctx.setConfig(CONFIG_GROUP, { [MODEL_KEY]: value });
        await reload();
        ui.toast('模型已保存');
      } catch (err) {
        ui.toast(errText(err), 'bad');
        if (state) modelSeg.setValue(state.model);
      }
    }

    async function saveArea(value: string): Promise<void> {
      try {
        await ctx.setConfig(CONFIG_GROUP, { [AREA_KEY]: value });
        await reload();
        ui.toast('清晰度已保存');
      } catch (err) {
        ui.toast(errText(err), 'bad');
        if (state) areaSeg.setValue(state.area);
      }
    }

    async function saveRatio(value: string): Promise<void> {
      try {
        await ctx.setConfig(CONFIG_GROUP, { [RATIO_KEY]: value });
        await reload();
        ui.toast('画面比例已保存');
      } catch (err) {
        ui.toast(errText(err), 'bad');
        if (state) ratioSelect.value = state.aspectRatio;
      }
    }

    async function saveKey(): Promise<void> {
      if (!state) return;
      const value = input.value.trim();
      if (!value) {
        ui.toast('密钥不能为空', 'bad');
        return;
      }
      const off = ui.disable(save, input);
      // 存完必须重读状态:否则页面会停在存之前的「未配置」上。
      if (await act('setKey', [value]) && (await reload())) {
        input.value = '';
        ui.toast('密钥已保存');
      }
      off.dispose();
    }

    async function clearKey(): Promise<void> {
      if (!state) return;
      if (!(await ui.confirm({ title: '清除已保存的密钥?', danger: true }))) return;
      if (await act('clearKey')) {
        await reload();
        ui.toast('密钥已清除');
      }
    }

    async function testConnection(): Promise<void> {
      const off = ui.disable(probeBtn);
      probeOut.replaceChildren(ui.msgline('正在测试…'));
      try {
        const result = await ctx.invoke<{ ok: boolean; message: string }>('test');
        probeOut.replaceChildren(ui.msgline(result.message, !result.ok));
      } catch (err) {
        probeOut.replaceChildren(ui.msgline(errText(err), true));
      }
      off.dispose();
    }

    void reload();
  },
};

const bundle: WebUiClientBundle = {
  // 键是局部 panel id,与服务端 `webUi().panels[].id` 一一对应。
  panels: { setup: setupPanel },
};

export default bundle;
