import { MarkdownView, Notice, Plugin, type TFile } from 'obsidian';
import { ApiError, call, type Calls, type PublishResult, type Settings } from './api';
import { dress } from './dress';
import { Images, putImage } from './images';
import { Ask, Preview, Queue } from './modals';
import { putMore } from './more';
import { newPost } from './new';
import { bundle, frontmatter, isDraft } from './note';
import { Tab } from './settings';

export default class Publisher extends Plugin {
  s!: Settings;
  private pulling = false;

  override async onload() {
    this.s = Object.assign({ site: 'https://pcworms.ir', key: '' }, await this.loadData());
    this.addSettingTab(new Tab(this));

    const current = () => { const f = this.app.workspace.getActiveFile(); return f?.extension === 'md' ? f : null; };
    const note = (id: string, name: string, fn: (f: TFile) => Promise<void>) => this.addCommand({
      id, name,
      checkCallback: check => { const f = current(); if (!f) return false; if (!check) void this.guard(() => fn(f)); return true; },
    });
    this.addRibbonIcon('send', 'پیش‌نمایش برای وبلاگ', () => { const f = current(); if (f) void this.guard(() => this.preview(f)); else new Notice('اول یک یادداشت باز کن.'); });
    this.addRibbonIcon('download', 'آوردن نوشته‌ها و برگه‌ها از وبلاگ', () => void this.guard(() => this.pull()));
    this.addRibbonIcon('image', 'تصویرهای این یادداشت', () => { const f = current(); if (f) new Images(this.app, this, f).open(); else new Notice('اول یک یادداشت باز کن.'); });
    this.addCommand({ id: 'new', name: 'نوشته‌ی جدید', icon: 'file-plus', callback: () => this.guard(() => newPost(this.app)) });
    note('preview', 'پیش‌نمایش این یادداشت', f => this.preview(f));
    note('publish', 'فرستادن این یادداشت', async f => { await this.publish(f); });
    note('draft', 'برگرداندن این یادداشت به پیش‌نویس', f => this.draft(f));
    note('unpublish', 'برداشتن این یادداشت از سایت', f => this.unpublish(f));
    note('properties', 'افزودن مشخصات نوشته', f => this.properties(f));
    note('page', 'افزودن مشخصات برگه', f => this.pageProperties(f));
    note('images', 'تصویرهای این یادداشت', async f => new Images(this.app, this, f).open());
    this.addCommand({ id: 'queue', name: 'صف بازبینی', callback: () => new Queue(this.app, this).open() });
    this.addCommand({ id: 'pull', name: 'آوردن نوشته‌ها و برگه‌ها به این والت', callback: () => this.guard(() => this.pull()) });

    const put = (id: string, name: string, text: (selected: string) => string) => this.addCommand({ id, name, editorCallback: ed => ed.replaceSelection(text(ed.getSelection())) });
    put('terminal', 'درج پنجره‌ی ترمینال', t => '```terminal title="terminal"\n' + (t || '$ ') + '\n```\n');
    put('code', 'درج کد با عنوان و خط برجسته', t => '```python title="main.py" {1}\n' + t + '\n```\n');
    put('tip', 'درج جعبه‌ی نکته', t => '> [!tip] نکته\n> ' + t.split('\n').join('\n> ') + '\n');

    this.addCommand({ id: 'more', name: 'گذاشتن «ادامه‌ی مطلب» اینجا', icon: 'scissors', editorCallback: putMore });
    this.addCommand({ id: 'image', name: 'گذاشتن تصویر از کامپیوتر', icon: 'image-plus', editorCallback: (ed, { file }) => { if (file) void this.guard(() => putImage(this.app, ed, file)); } });
    this.registerEvent(this.app.workspace.on('editor-menu', (menu, ed, { file }) => {
      menu.addItem(i => i.setTitle('گذاشتن «ادامه‌ی مطلب» اینجا').setIcon('scissors').onClick(() => putMore(ed)));
      if (!file) return;
      menu.addItem(i => i.setTitle('گذاشتن تصویر از کامپیوتر').setIcon('image-plus').onClick(() => void this.guard(() => putImage(this.app, ed, file))));
      menu.addItem(i => i.setTitle('تصویرهای این یادداشت').setIcon('image').onClick(() => new Images(this.app, this, file).open()));
    }));

    // نمایش بلوک terminal داخل خود Obsidian، شبیه سایت
    this.registerMarkdownCodeBlockProcessor('terminal', (src, el) => {
      const pre = el.createEl('pre', { cls: 'pcworms-term' });
      for (const line of src.split('\n')) {
        const m = line.match(/^((?:[\w@~.:\/\\-]*\s?)?[$#>])\s(.*)$/), row = pre.createDiv();
        if (m) { row.createSpan({ cls: 'ps', text: m[1] + ' ' }); row.createEl('b', { text: m[2] }); } else row.setText(line || ' ');
      }
    });
  }

  async guard(fn: () => Promise<void>) { try { await fn(); } catch (e) { new Notice((e as Error).message, 9000); } }

  call<K extends keyof Calls>(what: K, data: Calls[K][0]) { return call(this.s, what, data); }

  /** چیزی که همین حالا نوشته شده هم روی دیسک برود، پیش از آنکه از دیسک بخوانیم. */
  async save(file: TFile) { const v = this.app.workspace.getActiveViewOfType(MarkdownView); if (v?.file === file) await v.save(); }

  absolute(url: string) { return url.startsWith('/') ? this.s.site.trim().replace(/\/+$/, '') + url : url; }

  /** تصویرهایی که در والت نیستند ولی سایت دارد. null یعنی سایت هنوز این پرسش را نمی‌شناسد. */
  async found(file: TFile, links: string[]) {
    try { return (await this.call('media', { slug: String(frontmatter(this.app, file).slug || file.basename), links })).found; }
    catch (e) { if (e instanceof ApiError && e.status === 400) return null; throw e; }
  }

  async preview(file: TFile) {
    new Notice('در حال پخت پیش‌نمایش…');
    await this.save(file);
    const { missing: _, ...b } = await bundle(this.app, file), r = await this.call('preview', b);
    new Preview(this.app, { ...r, ...await dress(r.html) }, () => void this.guard(async () => { await this.publish(file); }), isDraft(frontmatter(this.app, file).draft)).open();
  }

  /** @returns آیا فرستاده شد؛ نه یعنی کاربر در یکی از پرسش‌ها منصرف شد */
  async publish(file: TFile, draft = isDraft(frontmatter(this.app, file).draft)): Promise<boolean> {
    await this.save(file);
    const { missing, ...b } = await bundle(this.app, file), had = missing.length ? await this.found(file, missing) : null;
    const lost = had ? missing.filter(l => !had[l]) : [];
    if (lost.length && !await this.ask('این تصویرها پیدا نشدند', `نه در والت هستند و نه روی سایت: ${lost.join('، ')}`, 'بدون آن‌ها بفرست')) return false;
    const sent = !!frontmatter(this.app, file).published;
    let r: PublishResult;
    try { r = await this.call('publish', { update: sent, ...(sent && !draft ? { was: 'published' as const } : {}), ...b }); }
    catch (e) {
      const shelved = e instanceof ApiError && /پیش‌نویس است/.test(e.message);   // از پنل یا دستگاه دیگری از انتشار درآمده
      if (!(e instanceof ApiError) || e.status !== 409 || !(shelved || /همین نامک هست/.test(e.message))) throw e;
      if (!await (shelved ? this.ask('دوباره منتشر شود؟', e.message, 'منتشر کن') : this.ask('به‌روزرسانی نوشته؟', e.message, 'به‌روز کن'))) return false;
      r = await this.call('publish', { update: true, ...b });
    }
    await this.app.fileManager.processFrontMatter(file, m => { m.slug = r.slug; if (r.status === 'draft') delete m.published; else if (r.url) m.published = r.url; });
    new Notice(r.message + (r.url ? '\n' + decodeURI(r.url) : ''), 8000);
    return true;
  }

  /** از انتشار به پیش‌نویس: `draft: true` می‌گذارد و می‌فرستد. برای انتشار دوباره همان خط را بردار و بفرست. */
  async draft(file: TFile) {
    const fm = frontmatter(this.app, file), had = fm.draft;
    if (fm.published && !await this.ask('برگرداندن به پیش‌نویس؟', `«${fm.title || file.basename}» از سایت برداشته می‌شود ولی روی سرور پیش‌نویس می‌ماند. نظرها و تصویرهایش هم می‌مانند.`, 'پیش‌نویس کن')) return;
    await this.save(file);
    await this.app.fileManager.processFrontMatter(file, m => { m.draft = true; });
    let done = false;
    try { done = await this.publish(file, true); }
    finally { if (!done) await this.app.fileManager.processFrontMatter(file, m => { if (had === undefined) delete m.draft; else m.draft = had; }); }   // نرسید؛ یادداشت هم همان بماند که بود
  }

  async unpublish(file: TFile) {
    const fm = frontmatter(this.app, file);
    if (!fm.slug) throw new Error('این یادداشت slug ندارد؛ پس هنوز فرستاده نشده است.');
    if (!await this.ask('برداشتن از سایت؟', `«${fm.title || file.basename}» از سایت برداشته می‌شود. یادداشت خودت دست نمی‌خورد.`, 'بردار')) return;
    new Notice((await this.call('delete', { slug: String(fm.slug) })).message);
    await this.app.fileManager.processFrontMatter(file, m => { delete m.published; });
  }

  async properties(file: TFile) {
    await this.app.fileManager.processFrontMatter(file, m => { m.title ??= file.basename; m.slug ??= ''; m.summary ??= ''; m.categories ??= []; m.tags ??= []; m.cover ??= ''; });
  }

  /** برگه: صفحه‌ی ثابتی مثل «درباره». سرور فقط از ویراستار می‌پذیرد. */
  async pageProperties(file: TFile) {
    await this.app.fileManager.processFrontMatter(file, m => { m.title ??= file.basename; m.slug ??= ''; m.type = 'page'; m.summary ??= ''; });
  }

  async pull() {
    if (this.pulling) return;   // دو بار زدن دکمه
    this.pulling = true;
    const wait = new Notice('در حال گرفتن مطالب…', 0);
    try {
      const { posts, pages = [] } = await this.call('list', {}), dir = 'pcworms', all = posts.length + pages.length;
      let i = 0;
      const step = () => { wait.setMessage(`در حال گرفتن مطالب… ${++i} از ${all}`); };
      const n = await this.bring(dir, posts, step), m = pages.length ? await this.bring(`${dir}/pages`, pages, step) : 0;
      new Notice(all ? `${n} نوشته‌ی تازه${pages.length ? ` و ${m} برگه‌ی تازه` : ''} در پوشه‌ی ${dir} گذاشته شد.` : 'با این کلید مطلبی روی سایت نیست. کلید «نویسنده» فقط نوشته‌های خودش را می‌گیرد.', 8000);
    } finally { this.pulling = false; wait.hide(); }
  }

  private async bring(dir: string, list: { slug: string }[], step: () => void) {
    const { vault } = this.app;
    let n = 0;
    if (!vault.getAbstractFileByPath(dir)) await vault.createFolder(dir);
    for (const { slug } of list) {
      step();
      const path = `${dir}/${slug.replace(/[\\/:*?"<>|#^\[\]]/g, '-')}.md`;
      if (vault.getAbstractFileByPath(path)) continue;   // فایل موجود هرگز بازنویسی نمی‌شود
      await vault.create(path, (await this.call('pull', { slug })).markdown);
      n++;
    }
    return n;
  }

  private ask(heading: string, text: string, yes: string) { const a = new Ask(this.app, heading, text, yes); a.open(); return a.answer; }
}
