import { Modal, Notice, Setting, TFile, requestUrl, type App, type Editor } from 'obsidian';
import type Publisher from './main';
import { frontmatter } from './note';

const SHOWN = /\.(jpe?g|png|gif|webp)$/i;                              // سایت همین‌ها را نشان می‌دهد
const IMAGE = /\.(jpe?g|png|gif|webp|hei[cf]|avif|svg|bmp|tiff?)$/i;
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const WIDTH = 1800, HEAVY = 1_500_000;                                 // سایت هم بیشتر از این پهنا نگه نمی‌دارد
const HOME = 'pcworms/media';

// بلوک کد (که دست نمی‌خورد)، ![[ویکی]]، یا ![متن](نشانی)
const EMBED = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]* *$|$(?![\s\S]))|!\[\[([^\]|#\n]+)([^\]\n]*)\]\]|!\[([^\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)((?:\s+"[^"\n]*")?)\)/gm;

const plain = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const remote = (link: string) => /^https?:\/\//i.test(link);
const isImage = (link: string) => IMAGE.test(link.split(/[?#]/)[0]);
export const unsupported = (name: string) => IMAGE.test(name) && !SHOWN.test(name);

/** روی تصویرهای متن راه می‌رود؛ اگر تابع پیوند تازه بدهد، جای قبلی می‌نشیند و زیرنویس و اندازه می‌ماند. */
export function walk(md: string, fn: (link: string) => string | undefined): string {
  return md.replace(EMBED, (all: string, fence?: string, wiki?: string, rest = '', alt = '', url = '', title = '') => {
    if (fence) return all;
    const link = wiki !== undefined ? wiki.trim() : remote(url) ? url : plain(url);
    const to = isImage(link) ? fn(link) : undefined;
    if (to === undefined) return all;
    return wiki !== undefined ? `![[${to}${rest}]]` : `![${alt}](${encodeURI(to).replace(/[()]/g, c => (c === '(' ? '%28' : '%29'))}${title})`;
  });
}

export const coverOf = (app: App, note: TFile) => { const c = frontmatter(app, note).cover; return typeof c === 'string' ? c.replace(/[!\[\]]/g, '').split('|')[0].trim() : ''; };

export function linksIn(md: string): string[] {
  const all = new Set<string>();
  walk(md, l => { all.add(l); return undefined; });
  return [...all];
}

async function redraw(data: ArrayBuffer, from: string, to: string): Promise<ArrayBuffer | null> {
  try {
    const pic = await createImageBitmap(new Blob([data], { type: from })), k = Math.min(1, WIDTH / pic.width);
    const c = new OffscreenCanvas(Math.round(pic.width * k), Math.round(pic.height * k)), g = c.getContext('2d')!;
    if (to === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(pic, 0, 0, c.width, c.height);
    const out = await c.convertToBlob({ type: to, quality: .88 });
    return out.type === to ? await out.arrayBuffer() : null;
  } catch { return null; }   // این دستگاه این نوع را باز نمی‌کند
}

/** عکس بزرگ پیش از فرستادن کوچک می‌شود؛ فایل داخل والت دست نمی‌خورد. */
export async function light(data: ArrayBuffer, ext: string): Promise<ArrayBuffer> {
  const type = TYPES[ext.toLowerCase()];
  if (!type || data.byteLength < HEAVY) return data;
  const out = await redraw(data, type, type);
  return out && out.byteLength < data.byteLength ? out : data;
}

const pick = (many = false) => new Promise<File[]>(ok => {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = 'image/*'; i.multiple = many;
  i.onchange = () => ok([...(i.files ?? [])]);
  i.addEventListener('cancel', () => ok([]));
  i.click();
});

async function folder(app: App, path: string) {
  let at = '';
  for (const part of path.split('/')) { at += (at && '/') + part; if (!app.vault.getAbstractFileByPath(at)) await app.vault.createFolder(at); }
}

/** عکس را کنار پیوست‌های دیگر والت می‌گذارد و پیوندش را برمی‌گرداند. هیچ فایلی بازنویسی نمی‌شود. */
async function adopt(app: App, note: TFile, file: File): Promise<string> {
  let data = await file.arrayBuffer(), name = file.name.replace(/[\\/:*?"<>|#^\[\]]/g, '-');
  if (!SHOWN.test(name)) {
    const jpg = await redraw(data, file.type, 'image/jpeg');
    if (!jpg) throw new Error(`سایت «${file.name}» را نشان نمی‌دهد و اینجا هم تبدیل نشد. نسخه‌ی JPG یا PNG آن را انتخاب کن.`);
    data = jpg; name = name.replace(/\.[^.]*$/, '') + '.jpg';
  }
  const f = await app.vault.createBinary(await app.fileManager.getAvailablePathForAttachment(name, note.path), data);
  return app.metadataCache.fileToLinktext(f, note.path);
}

/** تصویر از کامپیوتر یا گوشی، در پاراگراف خودش زیر سطر مکان‌نما. */
export async function putImage(app: App, ed: Editor, note: TFile) {
  const links: string[] = [];
  for (const f of await pick(true)) links.push(await adopt(app, note, f));
  if (!links.length) return;
  const lines = ed.getValue().split('\n'), end = lines[0].trim() === '---' ? lines.findIndex((l, i) => i > 0 && l.trim() === '---') : -1;
  const text = links.map(l => `![[${l}]]`).join('\n\n'), at = Math.max(ed.getCursor('to').line, end), line = lines[at];
  if (line.trim()) ed.replaceRange('\n\n' + text + (lines[at + 1]?.trim() ? '\n' : ''), { line: at, ch: line.length });
  else ed.replaceRange((lines[at - 1]?.trim() ? '\n' : '') + text + (lines[at + 1]?.trim() ? '\n' : ''), { line: at, ch: 0 }, { line: at, ch: line.length });
}

interface Shot { link: string; file: TFile | null; url?: string }

/** همه‌ی تصویرهای یک یادداشت: کدام روی کارت می‌آید، کدام در والت هست، و عوض کردنشان. */
export class Images extends Modal {
  constructor(app: App, private p: Publisher, private note: TFile) { super(app); }

  override onOpen() { this.contentEl.addClass('pcworms'); this.titleEl.setText('تصویرهای این یادداشت'); void this.p.guard(() => this.draw()); }
  override onClose() { this.contentEl.empty(); }

  private async shots(cover: string): Promise<Shot[]> {
    const links = linksIn(await this.app.vault.read(this.note));
    const list: Shot[] = [...new Set([...(cover ? [cover] : []), ...links])].map(link => {
      const f = remote(link) ? null : this.app.metadataCache.getFirstLinkpathDest(link, this.note.path);
      return { link, file: f instanceof TFile ? f : null };
    });
    const away = list.filter(s => !s.file && !remote(s.link));
    const found = away.length ? await this.p.found(this.note, away.map(s => s.link)) : null;
    for (const s of list) s.url = s.file ? this.app.vault.getResourcePath(s.file) : remote(s.link) ? s.link : found?.[s.link] && this.p.absolute(found[s.link]);
    return list;
  }

  async draw() {
    await this.p.save(this.note);
    const cover = coverOf(this.app, this.note), shots = await this.shots(cover), el = this.contentEl;
    const act = (fn: () => Promise<void>) => () => void this.p.guard(fn);
    el.empty();
    el.createEl('p', { cls: 'pcworms-dim', text: !shots.length ? 'این یادداشت تصویری ندارد؛ روی کارتش کرم خودش می‌آید.' : cover ? 'تصویر شاخص روی کارت می‌آید.' : 'تصویر شاخص نگذاشته‌ای؛ اولین تصویر متن روی کارت می‌آید.' });
    for (const s of shots) {
      const box = el.createDiv({ cls: 'pcworms-shot' }), here = !!s.file, big = (s.file?.stat.size ?? 0) >= HEAVY;
      if (s.url) { const i = box.createEl('img'); i.setAttribute('src', s.url); i.setAttribute('alt', ''); } else box.createDiv({ cls: 'pcworms-hole', text: '؟' });
      const state = here ? (unsupported(s.file!.name) ? 'سایت این نوع را نشان نمی‌دهد؛ عوضش کن' : big ? 'در والت؛ موقع فرستادن کوچک می‌شود' : 'در والت') : remote(s.link) ? 'از سایتی دیگر می‌آید' : s.url ? 'فقط روی سایت' : 'پیدا نشد؛ یکی دیگر به جایش بگذار';
      const row = new Setting(box).setName(s.link.split('/').pop()!).setDesc((s.link === cover ? 'تصویر شاخص، ' : '') + state);
      if (!here && s.url && !remote(s.link)) row.addButton(b => b.setButtonText('به والت بیاور').onClick(act(async () => { await this.bring(s); await this.draw(); })));
      if (s.link !== cover && !remote(s.link)) row.addButton(b => b.setButtonText('روی کارت').onClick(act(async () => { await this.setCover(s.link); await this.draw(); })));
      row.addButton(b => b.setButtonText('عوض کردن').onClick(act(() => this.swap(s.link, cover))));
    }
    const away = shots.filter(s => !s.file && s.url && !remote(s.link)), foot = new Setting(el);
    if (away.length > 1) foot.addButton(b => b.setButtonText('همه را به والت بیاور').onClick(act(async () => { for (const s of away) await this.bring(s); await this.draw(); })));
    foot.addButton(b => b.setButtonText('تصویر شاخص از کامپیوتر').setCta().onClick(act(async () => { const [f] = await pick(); if (f) { await this.setCover(await adopt(this.app, this.note, f)); await this.draw(); } })));
  }

  private setCover(link: string) { return this.app.fileManager.processFrontMatter(this.note, m => { m.cover = `[[${link}]]`; }); }

  /** عکس تازه با نام خودش می‌آید و همه‌جای همین یادداشت به جای قبلی می‌نشیند؛ عکس قبلی در والت می‌ماند. */
  private async swap(link: string, cover: string) {
    const [f] = await pick();
    if (!f) return;
    const to = await adopt(this.app, this.note, f);
    await this.app.vault.process(this.note, md => walk(md, l => (l === link ? to : undefined)));
    if (link === cover) await this.setCover(to);
    new Notice('عوض شد. برای دیدنش روی سایت، یادداشت را دوباره بفرست.');
    await this.draw();
  }

  /** تصویر سایت را طوری در والت می‌گذارد که همان پیوند داخل یادداشت کار کند. */
  private async bring(s: Shot) {
    const path = `${HOME}/${s.link.split('/').filter(x => x && !/^\.+$/.test(x)).map(x => x.replace(/[\\:*?"<>|#^\[\]]/g, '-')).join('/')}`;
    if (this.app.vault.getAbstractFileByPath(path)) return;
    const r = await requestUrl({ url: s.url!, throw: false });
    if (r.status !== 200) throw new Error(`«${s.link}» از سایت نیامد (${r.status}).`);
    await folder(this.app, path.slice(0, path.lastIndexOf('/')));
    await this.app.vault.createBinary(path, r.arrayBuffer);
  }
}
