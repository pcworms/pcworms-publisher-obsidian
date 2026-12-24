import { TFile, arrayBufferToBase64, type App, type FrontMatterCache } from 'obsidian';
import type { Asset, Bundle } from './api';

const FILES = /\.(jpe?g|png|gif|webp|pdf|mp4|webm)$/i;
const LIMIT = 12 * 1048576;

export const frontmatter = (app: App, file: TFile): Partial<FrontMatterCache> => app.metadataCache.getFileCache(file)?.frontmatter ?? {};

/** یادداشت و پیوست‌هایی که واقعا در آن آمده‌اند. */
export async function bundle(app: App, file: TFile): Promise<Bundle> {
  let markdown = await app.vault.read(file);
  const fm = frontmatter(app, file), title = `title: ${JSON.stringify(file.basename)}\n`;
  if (!fm.title) markdown = /^---\r?\n/.test(markdown) ? markdown.replace(/^---\r?\n/, () => `---\n${title}`) : `---\n${title}---\n${markdown}`;

  const want = (app.metadataCache.getFileCache(file)?.embeds ?? []).map(e => e.link);
  if (typeof fm.cover === 'string') want.push(fm.cover.replace(/[!\[\]]/g, ''));
  const assets: Asset[] = [], seen = new Map<string, string>();
  let size = 0;
  for (const link of want) {
    let name = link;
    try { name = decodeURIComponent(link.split('#')[0].split('|')[0]); } catch { /* نام فایل خودش درصد دارد */ }
    if (/^https?:/.test(name) || !FILES.test(name)) continue;
    const f = app.metadataCache.getFirstLinkpathDest(name, file.path);
    if (!(f instanceof TFile)) continue;
    const base = f.name.toLowerCase();
    if (seen.has(base)) {
      if (seen.get(base) !== f.path) throw new Error(`دو پیوست با نام «${f.name}» داری؛ نام یکی را عوض کن.`);
      continue;
    }
    seen.set(base, f.path);
    size += f.stat.size;
    if (size > LIMIT) throw new Error('پیوست‌ها از ۱۲ مگابایت بیشترند.');
    assets.push({ name: f.name, data: arrayBufferToBase64(await app.vault.readBinary(f)) });
  }
  return { markdown, assets };
}
