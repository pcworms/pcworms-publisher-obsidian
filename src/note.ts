import { TFile, arrayBufferToBase64, type App, type FrontMatterCache } from 'obsidian';
import type { Asset, Bundle } from './api';
import { light, linksIn, unsupported } from './images';

const FILES = /\.(jpe?g|png|gif|webp|pdf|mp4|webm)$/i;
const LIMIT = 12 * 1048576;

export const frontmatter = (app: App, file: TFile): Partial<FrontMatterCache> => app.metadataCache.getFileCache(file)?.frontmatter ?? {};

/** همان جواب‌هایی که سایت «بله» می‌داند؛ Obsidian گاهی true را متن می‌نویسد. */
export const isDraft = (v: unknown) => ['true', 'yes', 'on', '1', 'بله', 'آره'].includes(String(v ?? '').trim().toLowerCase());

/** یادداشت و پیوست‌هایی که واقعا در آن آمده‌اند. `missing` در والت نیستند؛ شاید روی سایت باشند. */
export async function bundle(app: App, file: TFile): Promise<Bundle & { missing: string[] }> {
  let markdown = await app.vault.read(file);
  const fm = frontmatter(app, file), title = `title: ${JSON.stringify(file.basename)}\n`;
  if (!fm.title) markdown = /^---\r?\n/.test(markdown) ? markdown.replace(/^---\r?\n/, () => `---\n${title}`) : `---\n${title}---\n${markdown}`;

  const want = (app.metadataCache.getFileCache(file)?.embeds ?? []).map(e => e.link).concat(linksIn(markdown));   // فهرست Obsidian چند لحظه از متن عقب است
  if (typeof fm.cover === 'string') want.push(fm.cover.replace(/[!\[\]]/g, ''));
  const assets: Asset[] = [], seen = new Map<string, string>(), missing = new Set<string>(), odd = new Set<string>();
  let size = 0;
  for (const link of want) {
    let name = link;
    try { name = decodeURIComponent(link.split('#')[0].split('|')[0]); } catch { /* نام فایل خودش درصد دارد */ }
    if (/^https?:/.test(name)) continue;
    if (unsupported(name)) { odd.add(name); continue; }
    if (!FILES.test(name)) continue;
    const f = app.metadataCache.getFirstLinkpathDest(name, file.path);
    if (!(f instanceof TFile)) { missing.add(name); continue; }
    const base = f.name.toLowerCase();
    if (seen.has(base)) {
      if (seen.get(base) !== f.path) throw new Error(`دو پیوست با نام «${f.name}» داری؛ نام یکی را عوض کن.`);
      continue;
    }
    seen.set(base, f.path);
    const raw = await app.vault.readBinary(f), data = await light(raw, f.extension);
    size += data === raw ? f.stat.size : data.byteLength;
    if (size > LIMIT) throw new Error(`پیوست‌ها با «${f.name}» از ۱۲ مگابایت بیشتر می‌شوند.`);
    assets.push({ name: f.name, ...(name.includes('/') ? { path: name } : {}), data: arrayBufferToBase64(data) });
  }
  if (odd.size) throw new Error(`سایت این تصویرها را نشان نمی‌دهد: ${[...odd].join('، ')}. در «تصویرهای این یادداشت» با JPG یا PNG عوضشان کن.`);
  return { markdown, assets, missing: [...missing] };
}
