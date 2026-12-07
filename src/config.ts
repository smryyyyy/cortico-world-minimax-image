import type { ConfigGroup } from 'cortico/core/types.ts';
import type { Language } from 'cortico/core/language.ts';

/** config.json 的 `worlds.minimax-image` 段。 */
export interface MinimaxImageConfigSection {
  enabled: boolean;
  /** 密钥所在的**环境变量名**。密钥值本身存在部署 .env,经面板写入,不进本段。 */
  secretEnv: string;
  /** 上游地址。国内站与国际站都可用,运行时可改。 */
  baseUrl: string;
  /** 模型名。 */
  model: string;
  /**
   * 清晰度(面积档位)。`auto` = 不指定,交给上游默认值(4K)。
   *
   * 设置说了算:工具调用里的尺寸参数一律忽略,只按这里来。
   */
  area: 'auto' | '1K' | '2K' | '4K';
  /**
   * 画面比例 `X:Y`。`auto` = 不指定,交给上游按提示词内容定。
   *
   * 设置说了算:工具调用里的尺寸参数一律忽略,只按这里来。
   */
  aspectRatio: string;
  /** 客户端超时(秒)。上游最长等 600 秒,不得低于它。 */
  timeoutSeconds: number;
}

export const MINIMAX_IMAGE_DEFAULTS: MinimaxImageConfigSection = {
  enabled: false,
  secretEnv: 'MINIMAX_API_KEY',
  baseUrl: 'https://api.minimaxi.com',
  model: 'MiniMax-H3-Image',
  area: 'auto',
  aspectRatio: 'auto',
  timeoutSeconds: 600,
};

/** 本 World 声明的可调项。 */
export function minimaxImageConfigGroup(language: Language): ConfigGroup {
  const zh = language === 'zh';
  return {
    id: 'world:minimax-image',
    owner: 'world:minimax-image',
    schema: {
      type: 'object',
      title: zh ? 'MiniMax 生图' : 'MiniMax Image',
      description: zh
        ? 'MiniMax 图像接口的地址、模型与密钥变量名。密钥值在页面上填,存进部署 .env。'
        : 'Endpoint, model and the environment variable that holds the API key. The key value is entered on the page and stored in the deployment .env.',
      properties: {
        'worlds.minimax-image.baseUrl': {
          type: 'string',
          title: zh ? '接口地址' : 'Endpoint',
          description: zh
            ? '国内站 https://api.minimaxi.com 或国际站 https://api.minimax.io。'
            : 'China site https://api.minimaxi.com or international https://api.minimax.io.',
          'x-hot': true,
        },
        'worlds.minimax-image.model': {
          type: 'string',
          title: zh ? '模型' : 'Model',
          enum: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'],
          'x-hot': true,
        },
        'worlds.minimax-image.area': {
          type: 'string',
          title: zh ? '清晰度' : 'Resolution',
          description: zh
            ? '出图面积档位。auto = 不指定,由上游按默认 4K 出。设置里选了就固定用它,画图时不再接受别的清晰度。'
            : 'Output area level. auto leaves it to the upstream default (4K). Once set here it is fixed; per-call values are ignored.',
          enum: ['auto', '1K', '2K', '4K'],
          'x-hot': true,
        },
        'worlds.minimax-image.aspectRatio': {
          type: 'string',
          title: zh ? '画面比例' : 'Aspect ratio',
          description: zh
            ? '出图比例。auto = 不指定,由上游按提示词内容定。设置里选了就固定用它,画图时不再接受别的比例。'
            : 'Output aspect ratio. auto leaves it to the upstream. Once set here it is fixed; per-call values are ignored.',
          enum: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
          'x-hot': true,
        },
        'worlds.minimax-image.secretEnv': {
          type: 'string',
          title: zh ? '密钥变量名' : 'Key variable',
          description: zh
            ? '密钥存在部署 .env 的哪个环境变量下。改了名字,面板里要重新填一次密钥。'
            : 'Which environment variable in the deployment .env holds the key. Change it and the key must be entered again.',
          'x-hot': false,
        },
        'worlds.minimax-image.timeoutSeconds': {
          type: 'integer',
          title: zh ? '超时(秒)' : 'Timeout (seconds)',
          minimum: 600,
          maximum: 1800,
          description: zh
            ? '上游最长等 600 秒,低于这个数会被服务端判为中途断开(服务端仍会完成生成并计费)。'
            : 'The server waits up to 600 seconds; a shorter timeout is treated as a disconnect (the server still finishes and bills).',
          'x-hot': true,
        },
      },
    },
  };
}
