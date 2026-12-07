import { describeTools, type WorldDefinition } from 'cortico/world.ts';
import { MINIMAX_IMAGE_DEFAULTS, type MinimaxImageConfigSection } from './config.ts';
import { MINIMAX_TOOL_DECLS, MinimaxImageWorld } from './world.ts';

export const MINIMAX_IMAGE: WorldDefinition<MinimaxImageConfigSection> = {
  id: 'minimax-image',
  label: 'MiniMax 生图',
  defaults: () => ({ ...MINIMAX_IMAGE_DEFAULTS }),
  // `ctx.cfg` 是 `worlds.minimax-image` 的活引用:热改的键现读即生效。
  create: (ctx) =>
    new MinimaxImageWorld({
      cfg: ctx.cfg,
      timezone: ctx.timezone,
      dataDir: ctx.dataDir,
      botDir: ctx.botDir,
      secret: (name) => ctx.secret(name),
      storeSecret: (name, value) => ctx.storeSecret(name, value),
    }),
  // 自描述:可能出现的全部工具,不进提示词。
  describe: {
    tools: describeTools(MINIMAX_TOOL_DECLS, {
      minimax_draw: {
        zh: '用 MiniMax-H3-Image 画图或改图,成图存进作品库并贴回对话。',
        en: 'Draws or edits an image with MiniMax-H3-Image, saves it to the gallery and attaches it to the conversation.',
      },
      minimax_list: {
        zh: '看这个 World 画过的图。',
        en: 'Lists the images this World has produced.',
      },
    }),
    events: [],
  },
};
