// جای خود Obsidian در آزمون‌ها: فقط همان بخشی که افزونه صدا می‌زند.
const Module = require('node:module'), path = require('node:path');

class El {
  constructor(tag = 'div', o = {}) { Object.assign(this, { tag, cls: o.cls || '', text: o.text || '', kids: [], attrs: {} }); }
  createEl(tag, o) { const e = new El(tag, o); this.kids.push(e); return e; }
  createDiv(o) { return this.createEl('div', o); }
  createSpan(o) { return this.createEl('span', o); }
  setText(t) { this.text = t; }
  addClass(c) { this.cls += ' ' + c; }
  setAttribute(k, v) { this.attrs[k] = v; }
  empty() { this.kids = []; }
  all(tag) { return this.kids.flatMap(k => [...(k.tag === tag ? [k] : []), ...k.all(tag)]); }
  get words() { return [this.text, ...this.kids.map(k => k.words)].join(' ').trim(); }
}
class Button { setButtonText(t) { this.text = t; return this; } setCta() { return this; } onClick(f) { this.click = f; return this; } }
class Input { constructor() { this.inputEl = { addEventListener: (_, f) => { this.key = key => f({ key, preventDefault() {} }); }, focus() {} }; } setValue(v) { this.value = v; return this; } onChange(f) { this.type = f; return this; } }
class Setting {
  constructor(el) { this.el = el.createEl('setting'); this.el.buttons = []; this.el.inputs = []; }
  setName(t) { this.el.text = t; return this; }
  setClass(c) { this.el.cls = c; return this; }
  setDesc(t) { this.el.createDiv({ text: t }); return this; }
  addButton(f) { const b = new Button(); f(b); this.el.buttons.push(b); return this; }
  addText(f) { const i = new Input(); f(i); this.el.inputs.push(i); return this; }
}
class TFile {
  constructor(p, data) { this.path = p; this.name = path.basename(p); this.extension = p.split('.').pop(); this.basename = this.name.replace(/\.\w+$/, ''); this.data = data; this.stat = { size: data.length }; }
}
class MarkdownView {}
class Modal {
  constructor(app) { this.app = app; this.contentEl = new El(); this.titleEl = new El(); this.modalEl = new El(); }
  open() { seen.modals.push(this); this.onOpen(); }
  close() { this.onClose(); }
  get input() { return this.contentEl.all('setting').flatMap(s => s.inputs)[0]; }
  button(t) { return this.contentEl.all('setting').flatMap(s => s.buttons).find(b => b.text === t); }
}
class Plugin {
  constructor(app, saved) { this.app = app; this.saved = saved; this.commands = {}; this.blocks = {}; }
  async loadData() { return this.saved; }
  async saveData(d) { this.saved = structuredClone(d); }
  addSettingTab(t) { this.tab = t; }
  addRibbonIcon(icon, _, f) { (this.ribbon ??= {})[icon] = f; }
  addCommand(c) { this.commands[c.id] = c; }
  registerEvent() {}
  registerMarkdownCodeBlockProcessor(lang, f) { this.blocks[lang] = f; }
}
const seen = { notices: [], modals: [], request: null };
const stub = {
  Plugin, Modal, Setting, TFile, MarkdownView,
  PluginSettingTab: class { constructor(app) { this.app = app; this.containerEl = new El(); } },
  Notice: class { constructor(m) { seen.notices.push(m); } setMessage(m) { seen.progress = m; } hide() { seen.hidden = true; } },
  arrayBufferToBase64: b => Buffer.from(b).toString('base64'),
  requestUrl: o => seen.request(o),
};
const load = Module._load;
Module._load = (name, ...rest) => name === 'obsidian' ? stub : load(name, ...rest);

module.exports = { seen, El, TFile, MarkdownView, Publisher: require('../main.js').default };
