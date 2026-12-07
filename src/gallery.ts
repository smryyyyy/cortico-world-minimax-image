/**
 * 作品库:成图落盘 + 一份索引。
 *
 * 目录与索引文件都在部署的数据目录下,文件名以 World id 开头,与其他 World 不打架。
 * 索引是"人看得懂的清单":什么时候、用什么提示词、出了几张、存在哪。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** 索引里的一条作品。 */
export interface GalleryEntry {
  /** 作品 id,也是成图文件名的一部分。 */
  id: string;
  /** 生成时间(部署时区的 ISO 串)。 */
  createdAt: string;
  /** 送上去的提示词。 */
  prompt: string;
  /** 上游改写后实际用的提示词。 */
  revisedPrompt?: string;
  /** 模型名。 */
  model: string;
  /** 实际尺寸,形如 `2720x1536`。 */
  size?: string;
  /** 出的文件名(在成图目录里)。 */
  file: string;
  /** 是否是图生图。 */
  edited?: boolean;
}

/** 索引文件的内容。 */
export interface GalleryIndex {
  version: 1;
  entries: GalleryEntry[];
}

/** 成图目录名;以 World id 开头。 */
export const GALLERY_DIR_NAME = 'minimax-image';

/** 索引文件名;以 World id 开头。 */
export const GALLERY_INDEX_NAME = 'minimax-image-gallery.json';

export function galleryDir(dataDir: string): string {
  return join(dataDir, GALLERY_DIR_NAME);
}

export function galleryIndexPath(dataDir: string): string {
  return join(dataDir, GALLERY_INDEX_NAME);
}

/** 读索引;文件不存在或坏了都当作空索引,不因为索引坏了就丢图。 */
export async function readGallery(dataDir: string): Promise<GalleryIndex> {
  try {
    const raw = await readFile(galleryIndexPath(dataDir), 'utf8');
    const parsed = JSON.parse(raw) as GalleryIndex;
    if (!parsed || !Array.isArray(parsed.entries)) return { version: 1, entries: [] };
    return { version: 1, entries: parsed.entries };
  } catch {
    return { version: 1, entries: [] };
  }
}

/** 写索引。 */
export async function writeGallery(dataDir: string, index: GalleryIndex): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  await writeFile(galleryIndexPath(dataDir), `${JSON.stringify(index, null, 2)}\n`, 'utf8');
}

/** 追加一条作品,最新的在前。 */
export async function appendGallery(dataDir: string, entry: GalleryEntry): Promise<GalleryIndex> {
  const index = await readGallery(dataDir);
  index.entries.unshift(entry);
  await writeGallery(dataDir, index);
  return index;
}

/** 把索引渲染成给人看的几行。 */
export function renderGallery(index: GalleryIndex, limit = 20): string {
  if (!index.entries.length) return '作品库还是空的。';
  const lines = index.entries.slice(0, limit).map((e) => {
    const size = e.size ? ` ${e.size}` : '';
    const kind = e.edited ? '改图' : '画图';
    return `${e.createdAt} · ${kind} · ${e.model}${size} · ${e.id}\n  ${e.prompt.slice(0, 60)}`;
  });
  const more = index.entries.length > limit ? `\n(还有 ${index.entries.length - limit} 条没显示)` : '';
  return `作品库(${index.entries.length} 条):\n${lines.join('\n')}${more}`;
}
