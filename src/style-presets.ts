/**
 * 画风预设。
 *
 * MiniMax-H3-Image 的接口**没有**画风字段,所以这里的画风不发给上游,而是翻译成
 * 一段画风描述拼在提示词前面。回执里的 `revised_prompt` 会显示上游最终用的提示词。
 */

/** 一个画风预设。 `phrase` 是拼进提示词的英文描述。 */
export interface StylePreset {
  /** 工具参数里用的标识。 */
  id: string;
  /** 给人看的中文名。 */
  zh: string;
  /** 给人看的英文名。 */
  en: string;
  /** 拼进提示词的画风描述。 */
  phrase: string;
}

export const STYLE_PRESETS: readonly StylePreset[] = [
  { id: 'anime', zh: '日系动画', en: 'Anime', phrase: 'anime style illustration, clean lineart, cel shading' },
  { id: 'manga', zh: '漫画', en: 'Manga', phrase: 'manga style, ink lineart, screentone shading' },
  { id: 'watercolor', zh: '水彩', en: 'Watercolor', phrase: 'watercolor painting, soft washes, visible paper texture' },
  { id: 'ink', zh: '水墨', en: 'Ink wash', phrase: 'Chinese ink wash painting, expressive brush strokes, rice paper texture' },
  { id: 'oil', zh: '油画', en: 'Oil painting', phrase: 'oil painting, thick impasto brushwork, canvas texture' },
  { id: 'pixel', zh: '像素', en: 'Pixel art', phrase: 'pixel art, crisp dithering, limited color palette' },
  { id: 'cyberpunk', zh: '赛博朋克', en: 'Cyberpunk', phrase: 'cyberpunk illustration, neon rim lighting, rain-slick streets' },
  { id: 'render3d', zh: '3D 渲染', en: '3D render', phrase: '3D render, soft subsurface scattering, studio lighting' },
  { id: 'photo', zh: '写实照片', en: 'Photorealistic', phrase: 'photorealistic photograph, natural light, fine detail' },
];

/** 画风标识集合;工具参数的枚举就是它。 */
export const STYLE_IDS: readonly string[] = STYLE_PRESETS.map((s) => s.id);

/** 按标识找画风;找不到返回 null。 */
export function findStyle(id: string): StylePreset | null {
  return STYLE_PRESETS.find((s) => s.id === id) ?? null;
}

/** 把画风描述与正文拼成最终提示词。没有画风时原样返回正文。 */
export function composePrompt(prompt: string, styleId: string | undefined): string {
  const style = styleId ? findStyle(styleId) : null;
  if (!style) return prompt;
  return `${style.phrase}. ${prompt}`;
}
