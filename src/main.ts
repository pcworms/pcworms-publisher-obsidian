import { Notice, Plugin, type TFile } from 'obsidian';
import { ApiError, call, type Calls, type PublishResult, type Settings } from './api';
import { Ask, Preview, Queue } from './modals';
import { bundle, frontmatter } from './note';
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
    note('preview', 'پیش‌نمایش این یادداشت', f => this.preview(f));
    note('publish', 'فرستادن این یادداشت', f => this.publish(f));
    note('unpublish', 'برداشتن این یادداشت از سایت', f => this.unpublish(f));
    note('properties', 'افزودن مشخصات نوشته', f => this.properties(f));
    note('page', 'افزودن مشخصات برگه', f => this.pageProperties(f));
    this.addCommand({ id: 'queue', name: 'صف بازبینی', callback: () => new Queue(this.app, this).open() });
    this.addCommand({ id: 'pull', name: 'آوردن نوشته‌ها و برگه‌ها به این والت', callback: () => this.guard(() => this.pull()) });

    const put = (id: string, name: string, text: (selected: string) => string) => this.addCommand({ id, name, editorCallback: ed => ed.replaceSelection(text(ed.getSelection())) });
    put('terminal', 'درج پنجره‌ی ترمینال', t => '```terminal title="terminal"\n' + (t || '$ ') + '\n```\n');
    put('code', 'درج کد با عنوان و خط برجسته', t => '```python title="main.py" {1}\n' + t + '\n```\n');
    put('tip', 'درج جعبه‌ی نکته', t => '> [!tip] نکته\n> ' + t.split('\n').join('\n> ') + '\n');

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

  async preview(file: TFile) {
    new Notice('در حال پخت پیش‌نمایش…');
    const r = await this.call('preview', await bundle(this.app, file));
    new Preview(this.app, r, () => void this.guard(() => this.publish(file))).open();
  }

  async publish(file: TFile) {
    const b = await bundle(this.app, file);
    let r: PublishResult;
    try { r = await this.call('publish', { update: !!frontmatter(this.app, file).published, ...b }); }
    catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409 || !/همین نامک هست/.test(e.message)) throw e;
      if (!await this.ask('به‌روزرسانی نوشته؟', e.message, 'به‌روز کن')) return;
      r = await this.call('publish', { update: true, ...b });
    }
    await this.app.fileManager.processFrontMatter(file, m => { m.slug = r.slug; if (r.url) m.published = r.url; });
    new Notice(r.message + (r.url ? '\n' + decodeURI(r.url) : ''), 8000);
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
