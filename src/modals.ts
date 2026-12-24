import { Modal, Notice, Setting, type App } from 'obsidian';
import type { PreviewResult } from './api';
import type Publisher from './main';

/** پرسش بله و نه. بستن پنجره یعنی نه. */
export class Ask extends Modal {
  private done!: (yes: boolean) => void;
  readonly answer = new Promise<boolean>(r => { this.done = r; });

  constructor(app: App, private heading: string, private text: string, private yes: string) { super(app); }

  override onOpen() {
    this.contentEl.addClass('pcworms');
    this.titleEl.setText(this.heading);
    this.contentEl.createEl('p', { text: this.text });
    new Setting(this.contentEl)
      .addButton(b => b.setButtonText(this.yes).setCta().onClick(() => { this.done(true); this.close(); }))
      .addButton(b => b.setButtonText('نه').onClick(() => this.close()));
  }

  override onClose() { this.done(false); }
}

export class Preview extends Modal {
  constructor(app: App, readonly r: PreviewResult, private send: () => void) { super(app); }

  override onOpen() {
    this.modalEl.addClass('pcworms-preview');
    this.titleEl.setText('پیش‌نمایش');
    if (this.r.unresolved.length) this.contentEl.createEl('p', { cls: 'pcworms-warn', text: 'این‌ها روی سایت پیدا نشدند و بدون پیوند می‌آیند: ' + this.r.unresolved.join('، ') });
    const f = this.contentEl.createEl('iframe');
    f.setAttribute('sandbox', '');   // صفحه‌ی پیش‌نمایش هیچ اسکریپتی اجرا نمی‌کند
    f.srcdoc = this.r.html;
    new Setting(this.contentEl)
      .setName(this.r.exists ? 'نوشته‌ای با این نامک هست؛ همان به‌روز می‌شود.' : 'نشانی: /' + this.r.slug + '/')
      .addButton(b => b.setButtonText('فرستادن').setCta().onClick(() => { this.close(); this.send(); }));
  }

  override onClose() { this.contentEl.empty(); }
}

const KINDS: Record<string, string> = { post: 'نوشته', comment: 'نظر', webmention: 'پیوند از وبلاگ دیگر', neighbor: 'همسایه‌ی تازه' };

export class Queue extends Modal {
  constructor(app: App, private p: Publisher) { super(app); }

  override onOpen() { this.contentEl.addClass('pcworms'); this.titleEl.setText('صف بازبینی'); void this.load(); }

  async load() {
    const el = this.contentEl;
    el.empty();
    let items;
    try { items = (await this.p.call('queue', {})).items; } catch (e) { el.createEl('p', { text: (e as Error).message }); return; }
    if (!items.length) { el.createEl('p', { text: 'صف خالی است.' }); return; }
    for (const i of items) {
      const box = el.createDiv({ cls: 'pcworms-item' });
      box.createEl('strong', { text: `${KINDS[i.kind] || i.kind}: ${i.name}` });
      if (i.on) box.createDiv({ cls: 'pcworms-dim', text: i.on });
      if (i.url) box.createDiv({ cls: 'pcworms-dim', text: i.url });
      if (i.text) box.createEl('pre', { text: i.text });
      const act = async (verdict: 'approve' | 'reject') => {
        try { new Notice((await this.p.call('moderate', { id: i.id, verdict })).message); void this.load(); }
        catch (e) { new Notice((e as Error).message, 8000); }
      };
      new Setting(box)
        .addButton(b => b.setButtonText('تایید').setCta().onClick(() => act('approve')))
        .addButton(b => b.setButtonText('رد').onClick(() => act('reject')));
    }
  }

  override onClose() { this.contentEl.empty(); }
}
