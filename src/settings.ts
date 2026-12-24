import { Notice, PluginSettingTab, Setting } from 'obsidian';
import type Publisher from './main';

export class Tab extends PluginSettingTab {
  constructor(private p: Publisher) { super(p.app, p); }

  override display() {
    const el = this.containerEl, s = this.p.s, save = () => this.p.saveData(s);
    el.empty();
    el.addClass('pcworms');
    new Setting(el).setName('نشانی سایت').addText(t => t.setValue(s.site).onChange(v => { s.site = v; void save(); }));
    new Setting(el)
      .setName('کلید نویسندگی')
      .setDesc('در فایل data.json همین افزونه می‌ماند. اگر والت را در گیت یا سرویس عمومی می‌گذاری، آن فایل را کنار بگذار.')
      .addText(t => { t.inputEl.type = 'password'; t.setValue(s.key).onChange(v => { s.key = v; void save(); }); });
    new Setting(el).setName('آزمایش اتصال').addButton(b => b.setButtonText('بررسی').onClick(() => this.p.guard(async () => {
      const r = await this.p.call('whoami', {});
      new Notice(`وصل شد: ${r.id}، ${r.role === 'editor' ? 'ویراستار' : 'نویسنده'}`);
    })));
  }
}
