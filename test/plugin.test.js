// روی خود main.js ساخته‌شده اجرا می‌شود، نه روی src؛ یعنی همان فایلی که نصب خواهد شد.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { createHash, createHmac } = require('node:crypto');
const { seen, El, TFile, Publisher } = require('./obsidian.js');

const KEY = 'ali:s3cret-کلید', SITE = 'https://blog.test';
const tick = () => new Promise(r => setImmediate(r));

/** وبلاگ ساختگی: امضا را جدا از کد افزونه حساب می‌کند و پاسخ آماده می‌دهد. */
function blog(answers) {
  const got = [];
  seen.notices.length = seen.modals.length = 0;
  seen.request = async o => {
    if (!o.body) { got.push({ what: 'file', url: o.url, headers: o.headers }); return { status: 200, arrayBuffer: Buffer.from('از سایت') }; }
    const h = o.headers, digest = createHash('sha256').update(o.body).digest('hex');
    const want = createHmac('sha256', KEY.slice(4)).update(`worm1\n${h['X-Worm-User']}\n${h['X-Worm-Time']}\n${h['X-Worm-Nonce']}\n${digest}`).digest('hex');
    assert.equal(h['X-Worm-Sign'], want, 'امضا');
    assert.ok(!JSON.stringify(o).includes(KEY.slice(4)), 'کلید نباید فرستاده شود');
    const { do: what, ...data } = JSON.parse(o.body);
    got.push({ what, data, url: o.url, nonce: h['X-Worm-Nonce'], time: +h['X-Worm-Time'] });
    const a = typeof answers[what] === 'function' ? answers[what](data) : answers[what];
    return { status: a?.status ?? 200, get json() { return JSON.parse(a?.raw ?? JSON.stringify(a ?? {})); } };
  };
  return got;
}

async function open({ files = [], fm, embeds = [], saved = { site: SITE, key: KEY } } = {}) {
  const byPath = new Map(files.map(f => [f.path, f])), state = { fm };
  const app = {
    vault: {
      read: async f => f.data, readBinary: async f => f.data, createFolder: async p => byPath.set(p, {}),
      getAbstractFileByPath: p => byPath.get(p) ?? null, create: async (p, d) => byPath.set(p, new TFile(p, d)),
      createBinary: async (p, d) => { assert.ok(!byPath.has(p), 'فایل والت بازنویسی شد'); const f = new TFile(p, Buffer.from(d)); byPath.set(p, f); files.push(f); return f; },
      process: async (f, fn) => { f.data = fn(f.data); }, getResourcePath: f => 'app://' + f.path,
    },
    workspace: { getActiveFile: () => state.active ?? null, getActiveViewOfType: () => state.view ?? null, on: (what, f) => { state[what] = f; } },
    metadataCache: { getFileCache: () => ({ frontmatter: state.fm, embeds: embeds.map(link => ({ link })) }), getFirstLinkpathDest: n => files.find(f => f.path === n || f.path.endsWith('/' + n)) ?? null, fileToLinktext: f => f.name },
    fileManager: { processFrontMatter: async (_, cb) => { cb(state.fm ??= {}); }, getAvailablePathForAttachment: async n => { let i = 0, p; do p = 'files/' + (i ? n.replace(/(\.\w+)$/, ` ${i}$1`) : n); while (byPath.has(p) && ++i); return p; } },
  };
  const p = new Publisher(app, saved);
  await p.onload();
  return { p, state, byPath };
}

test('فایل‌های نسخه با هم می‌خوانند', () => {
  const m = JSON.parse(fs.readFileSync('manifest.json')), v = JSON.parse(fs.readFileSync('versions.json'));
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  assert.equal(m.id, 'pcworms-publisher', 'عوض شدن id تنظیمات کاربران را گم می‌کند');
  assert.ok(Object.values(v).includes(m.minAppVersion), 'minAppVersion تازه را به versions.json هم اضافه کن');
});

test('درخواست‌ها امضا دارند و هر بار یکتا هستند', async () => {
  const got = blog({ whoami: { id: 'ali', role: 'writer' } }), { p } = await open();
  await p.call('whoami', {}); await p.call('whoami', {});
  assert.equal(got[0].url, SITE + '/api/');
  assert.match(got[0].nonce, /^[0-9a-f]{32}$/);
  assert.notEqual(got[0].nonce, got[1].nonce);
  assert.ok(Math.abs(got[0].time - Date.now() / 1000) < 5);
});

test('کلید فقط روی https یا همین دستگاه به کار می‌رود', async () => {
  const got = blog({ whoami: {} });
  for (const site of ['http://pcworms.ir', 'http://localhost.evil.com', 'ftp://x', 'pcworms.ir', '']) await assert.rejects((await open({ saved: { site, key: KEY } })).p.call('whoami', {}), /https/, site);
  for (const key of ['', 'nokey', ':x']) await assert.rejects((await open({ saved: { site: SITE, key } })).p.call('whoami', {}), /کلید نویسندگی/, key);
  assert.equal(got.length, 0);
  for (const site of ['http://localhost:8099', 'http://127.0.0.1', SITE + '/ ']) await (await open({ saved: { site, key: KEY } })).p.call('whoami', {});
  assert.equal(got.length, 3);
  assert.equal(got[2].url, SITE + '/api/');
});

test('خطای شبکه و پاسخ خراب پیام روشن دارند', async () => {
  const { p } = await open();
  blog({ whoami: { raw: '<html>502' } }); await assert.rejects(p.call('whoami', {}), /خوانا نبود/);
  blog({ whoami: { status: 401, error: 'امضا پذیرفته نشد' } }); await assert.rejects(p.call('whoami', {}), /امضا پذیرفته نشد/);
  seen.request = async () => { throw new Error('net::ERR'); }; await assert.rejects(p.call('whoami', {}), /وصل نشد/);
});

test('پیش‌نمایش: عنوان و پیوست‌ها همراه یادداشت می‌روند', async () => {
  const png = new TFile('img/عکس.PNG', Buffer.from('png')), note = new TFile('a $& b.md', '---\ntags: [x]\n---\nمتن');
  const got = blog({ preview: { html: '<p>سلام</p>', slug: 'a', exists: false, unresolved: ['گم‌شده'] }, publish: { slug: 'a', message: 'رسید' } });
  const { p, state } = await open({ files: [png, note], fm: { cover: '[[عکس.PNG]]' }, embeds: ['عکس.PNG|300', encodeURIComponent('عکس.PNG'), 'https://x.test/a.png', 'یادداشت دیگر', 'نیست.png'] });
  state.active = note;
  assert.equal(p.commands.preview.checkCallback(true), true); assert.equal(got.length, 0, 'فقط پرسیدن نباید چیزی بفرستد');
  p.ribbon.send(); while (!seen.modals.length) await tick();
  assert.equal(got[0].data.markdown, '---\ntitle: "a $& b"\ntags: [x]\n---\nمتن');
  assert.deepEqual(got[0].data.assets, [{ name: 'عکس.PNG', data: Buffer.from('png').toString('base64') }]);
  const m = seen.modals[0], [frame] = m.contentEl.all('iframe');
  assert.equal(frame.attrs.sandbox, ''); assert.equal(frame.srcdoc, '<p>سلام</p>'); assert.match(m.contentEl.words, /گم‌شده/);
  m.button('فرستادن').click(); while (!state.fm.slug) await tick();
  assert.deepEqual(got.map(g => g.what), ['preview', 'media', 'publish']);
});

test('دو پیوست هم‌نام و پیوست سنگین فرستاده نمی‌شوند', async () => {
  const note = new TFile('n.md', 'متن'), got = blog({});
  const a = new TFile('1/a.png', Buffer.from('1')), b = new TFile('2/A.png', Buffer.from('2'));
  await assert.rejects((await open({ files: [a, b], embeds: ['1/a.png', '2/A.png'] })).p.publish(note), /دو پیوست/);
  a.stat.size = 13 * 1048576;
  await assert.rejects((await open({ files: [a], embeds: ['1/a.png'] })).p.publish(note), /۱۲ مگابایت/);
  assert.equal(got.length, 0);
});

test('انتشار: جایگزینی نوشته‌ی قبلی اجازه می‌خواهد', async () => {
  const note = new TFile('n.md', 'متن'), url = SITE + '/' + encodeURIComponent('نامک') + '/';
  const got = blog({ publish: d => d.update ? { slug: 'نامک', url, message: 'منتشر شد.' } : { status: 409, error: 'نوشته‌ی «x» با همین نامک هست.' } });
  const { p, state } = await open();
  let go = p.publish(note); while (!seen.modals.length) await tick();
  seen.modals.pop().button('نه').click(); await go;
  assert.equal(got.length, 1); assert.equal(state.fm, undefined);
  go = p.publish(note); while (!seen.modals.length) await tick();
  seen.modals.pop().button('به‌روز کن').click(); await go;
  assert.deepEqual(state.fm, { slug: 'نامک', published: url }); assert.match(seen.notices.at(-1), /نامک/);
  await p.publish(note); assert.equal(got.at(-1).data.update, true); assert.equal(got.length, 4, 'نوشته‌ی منتشرشده دوباره نمی‌پرسد');
});

test('برداشتن از سایت تایید می‌خواهد و یادداشت را نگه می‌دارد', async () => {
  const note = new TFile('n.md', 'متن'), got = blog({ delete: { message: 'برداشته شد' } });
  await assert.rejects((await open()).p.unpublish(note), /slug ندارد/);
  const { p, state } = await open({ fm: { slug: 12, published: 'x' } });
  let go = p.unpublish(note); await tick(); seen.modals.pop().close(); await go; assert.equal(got.length, 0);
  go = p.unpublish(note); await tick(); seen.modals.pop().button('بردار').click(); await go;
  assert.deepEqual(got[0].data, { slug: '12' }); assert.deepEqual(state.fm, { slug: 12 }); assert.equal(note.data, 'متن');
});

test('آوردن نوشته‌ها فایل موجود را بازنویسی نمی‌کند', async () => {
  const mine = new TFile('pcworms/a.md', 'نسخه‌ی خودم'), got = blog({ list: { posts: [{ slug: 'a' }, { slug: '../../b' }] }, pull: d => ({ markdown: 'از سایت ' + d.slug }) });
  const { p, byPath } = await open({ files: [mine] });
  await p.pull();
  assert.equal(byPath.get('pcworms/a.md').data, 'نسخه‌ی خودم');
  assert.equal(byPath.get('pcworms/..-..-b.md').data, 'از سایت ../../b', 'نامک نباید از پوشه بیرون بزند');
  assert.deepEqual(got.map(g => g.what), ['list', 'pull']);
});

test('ویراستار برگه‌ها را هم می‌گیرد، جدا از نوشته‌ها', async () => {
  const mine = new TFile('pcworms/pages/write.md', 'نسخه‌ی خودم');
  const got = blog({ list: { posts: [{ slug: 'about' }], pages: [{ slug: 'about' }, { slug: 'write' }] }, pull: d => ({ markdown: 'از سایت ' + d.slug }) });
  const { p, byPath } = await open({ files: [mine] });
  await p.pull();
  assert.ok(byPath.has('pcworms/about.md') && byPath.has('pcworms/pages/about.md'));
  assert.equal(byPath.get('pcworms/pages/write.md').data, 'نسخه‌ی خودم');
  assert.equal(got.length, 3); assert.match(seen.notices.at(-1), /1 نوشته‌ی تازه و 1 برگه‌ی تازه/);
});

test('دکمه‌ی گرفتن مطالب در نوار کناری و تنظیمات هست', async () => {
  let posts = [{ slug: 'a' }, { slug: 'b' }];
  const got = blog({ list: () => ({ posts, pages: [] }), pull: d => ({ markdown: d.slug }) }), { p, byPath } = await open();
  seen.hidden = false; p.ribbon.download(); p.ribbon.download(); while (!seen.hidden) await tick();
  assert.equal(got.filter(g => g.what === 'list').length, 1, 'دو بار زدن، دو بار نمی‌گیرد');
  assert.ok(byPath.has('pcworms/a.md') && byPath.has('pcworms/b.md')); assert.match(seen.progress, /2 از 2/);
  p.tab.display(); const s = p.tab.containerEl.all('setting').find(x => x.text === 'گرفتن مطالب');
  posts = []; seen.hidden = false; s.buttons[0].click(); while (!seen.hidden) await tick();
  assert.match(seen.notices.at(-1), /مطلبی روی سایت نیست/);
  seen.request = async () => { throw new Error('x'); }; seen.hidden = false; p.ribbon.download(); while (!seen.hidden) await tick(); await tick();
  assert.match(seen.notices.at(-1), /وصل نشد/); assert.equal(p.pulling, false, 'بعد از خطا دوباره می‌شود زد');
});

test('مشخصات برگه نوع را می‌گذارد و نوشته‌ی کاربر را نگه می‌دارد', async () => {
  const { p, state } = await open({ fm: { title: 'قوانین', tags: ['x'] } });
  await p.pageProperties(new TFile('n.md', 'متن'));
  assert.deepEqual(state.fm, { title: 'قوانین', tags: ['x'], slug: '', type: 'page', summary: '' });
});

test('صف بازبینی نشان داده و تایید می‌شود', async () => {
  let items = [{ id: 'c1', kind: 'comment', name: 'مهمان', text: '<b>سلام</b>', on: 'نوشته' }];
  const got = blog({ queue: () => ({ items }), moderate: () => { items = []; return { message: 'تایید شد.' }; } }), { p } = await open();
  p.commands.queue.callback(); await tick(); await tick(); while (!seen.modals[0].contentEl.kids.length) await tick();
  const m = seen.modals[0]; assert.match(m.contentEl.words, /نظر: مهمان/); assert.equal(m.contentEl.all('pre')[0].text, '<b>سلام</b>');
  m.button('تایید').click(); while (!/خالی/.test(m.contentEl.words)) await tick();
  assert.deepEqual(got.find(g => g.what === 'moderate').data, { id: 'c1', verdict: 'approve' });
});

test('تنظیمات ذخیره می‌شود و کلید پنهان است', async () => {
  blog({ whoami: { id: 'ali', role: 'editor' } });
  const { p } = await open({ saved: null }); p.tab.display();
  const [site, key, probe] = p.tab.containerEl.all('setting');
  assert.equal(site.inputs[0].value, 'https://pcworms.ir'); assert.equal(key.inputs[0].inputEl.type, 'password');
  site.inputs[0].type(SITE); key.inputs[0].type(KEY); await tick(); assert.deepEqual(p.saved, { site: SITE, key: KEY });
  probe.buttons[0].click(); while (!seen.notices.length) await tick(); assert.match(seen.notices[0], /ali، ویراستار/);
});

/** پنجره‌ی انتخاب فایل: هر بار همین عکس‌ها را می‌دهد. */
function chooser(...files) {
  globalThis.document = { createElement: () => ({ files, addEventListener() {}, click() { this.onchange(); } }) };
}
const photo = (name, text = name, type = 'image/png') => ({ name, type, arrayBuffer: async () => new Uint8Array(Buffer.from(text)).buffer });
const row = (m, t) => m.contentEl.all('setting').find(s => s.text === t);

test('عوض کردن تصویر: همه‌جای متن، با زیرنویس، بدون دست زدن به کد و فایل قبلی', async () => {
  blog({ media: { found: {} } }); chooser(photo('تازه (۱).png'));
  const old = new TFile('files/قدیمی.png', Buffer.from('a')), note = new TFile('n.md', '![[قدیمی.png|زیرنویس]]\n\n```md\n![[قدیمی.png]]\n```\n![x](%D9%82%D8%AF%DB%8C%D9%85%DB%8C.png "t") ![[دیگر.png]]');
  const { p, state, byPath } = await open({ files: [old, note], fm: { cover: '[[قدیمی.png]]' } });
  state.active = note; p.ribbon.image(); const m = seen.modals.at(-1); while (!row(m, 'قدیمی.png')) await tick();
  assert.match(row(m, 'قدیمی.png').words, /تصویر شاخص، در والت/); assert.match(row(m, 'دیگر.png').words, /پیدا نشد/);
  row(m, 'قدیمی.png').buttons.find(b => b.text === 'عوض کردن').click(); while (!row(m, 'تازه (۱).png')) await tick();
  assert.equal(note.data, '![[تازه (۱).png|زیرنویس]]\n\n```md\n![[قدیمی.png]]\n```\n![x](' + encodeURI('تازه ') + '%28' + encodeURI('۱') + '%29.png "t") ![[دیگر.png]]');
  assert.equal(state.fm.cover, '[[تازه (۱).png]]'); assert.ok(byPath.has('files/تازه (۱).png')); assert.equal(old.data.toString(), 'a');
  row(m, 'دیگر.png').buttons.find(b => b.text === 'روی کارت').click(); while (state.fm.cover !== '[[دیگر.png]]') await tick();
});

test('تصویر سایت به والت می‌آید و همان پیوند کار می‌کند', async () => {
  const note = new TFile('pcworms/x.md', '![[2024/12/a.png]]\n![[2024/12/b.png]] ![[../../c.png]]');
  const got = blog({ media: d => ({ found: Object.fromEntries(d.links.map(l => [l, '/media/' + l + '?v=1'])) }) });
  const { p, byPath } = await open({ files: [note], fm: { slug: 'x' } });
  p.app.workspace.getActiveFile = () => note; p.commands.images.checkCallback(false);
  const m = seen.modals.at(-1); while (!m.button('همه را به والت بیاور')) await tick();
  assert.equal(m.contentEl.all('img')[0].attrs.src, SITE + '/media/2024/12/a.png?v=1');
  m.button('همه را به والت بیاور').click(); while (m.button('همه را به والت بیاور')) await tick();
  assert.ok(byPath.has('pcworms/media/2024/12/a.png') && byPath.has('pcworms/media/2024/12/b.png') && byPath.has('pcworms/media/c.png'), 'از پوشه بیرون نزند');
  const file = got.find(g => g.what === 'file'); assert.equal(file.url, SITE + '/media/2024/12/a.png?v=1'); assert.equal(file.headers, undefined, 'امضا با تصویر نمی‌رود');
});

test('تصویر گم‌شده و نوع ناشناخته پیش از انتشار گفته می‌شود', async () => {
  const note = new TFile('n.md', '![[نیست.png]] ![[2024/12/a.png]]');
  const got = blog({ media: { found: { '2024/12/a.png': '/media/a.png' } }, publish: { slug: 'n', message: 'رسید' } });
  const { p } = await open({ files: [note] });
  let go = p.publish(note); while (!seen.modals.length) await tick();
  assert.match(seen.modals[0].contentEl.words, /نیست\.png/); assert.doesNotMatch(seen.modals[0].contentEl.words, /a\.png/);
  seen.modals.pop().button('نه').click(); await go; assert.ok(!got.some(g => g.what === 'publish'));
  go = p.publish(note); while (!seen.modals.length) await tick(); seen.modals.pop().button('بدون آن‌ها بفرست').click(); await go; assert.equal(got.at(-1).what, 'publish'); assert.ok(!('missing' in got.at(-1).data));
  const old = blog({ media: { status: 400, error: 'کار ناشناخته' }, publish: { slug: 'n', message: 'رسید' } }); await p.publish(note); assert.equal(old.at(-1).what, 'publish', 'موتور قدیمی سایت هم کار می‌کند');
  const heic = new TFile('n2.md', '![[IMG_1.HEIC]]'); await assert.rejects((await open({ files: [heic, new TFile('IMG_1.HEIC', Buffer.from('x'))] })).p.publish(heic), /نشان نمی‌دهد: IMG_1/);
});

test('عکس بزرگ پیش از فرستادن کوچک می‌شود و فایل والت همان می‌ماند', async () => {
  const big = new TFile('files/a.JPG', Buffer.alloc(3e6, 1)), note = new TFile('n.md', '![[files/a.JPG]]'), got = blog({ publish: { slug: 'n', message: 'x' } }); let size;
  globalThis.createImageBitmap = async () => ({ width: 3600, height: 2400 });
  globalThis.OffscreenCanvas = class { constructor(w, h) { size = [w, h]; } getContext() { return { fillRect() {}, drawImage() {} }; } async convertToBlob({ type }) { return new Blob(['کوچک'], { type }); } };
  try { await (await open({ files: [big, note] })).p.publish(note); } finally { delete globalThis.createImageBitmap; delete globalThis.OffscreenCanvas; }
  assert.deepEqual(size, [1800, 1200]); assert.deepEqual(got[0].data.assets, [{ name: 'a.JPG', path: 'files/a.JPG', data: Buffer.from('کوچک').toString('base64') }]); assert.equal(big.data.length, 3e6);
});

test('گذاشتن تصویر: در پاراگراف خودش، نه وسط جمله', async () => {
  blog({}); chooser(photo('a.png'), photo('b.png')); const note = new TFile('n.md', '');
  const { p, byPath } = await open({ files: [note] });
  const put = async t => { const ed = editor(t), n = byPath.size; p.commands.image.editorCallback(ed, { file: note }); while (byPath.size < n + 2) await tick(); await tick(); await tick(); return ed.getValue(); };
  assert.equal(await put('یک |دو\nسه'), 'یک دو\n\n![[a.png]]\n\n![[b.png]]\n\nسه');
  assert.equal(await put('یک\n|\nدو'), 'یک\n\n![[a 1.png]]\n\n![[b 1.png]]\n\nدو');
  assert.equal(await put('---\nti|tle: x\n---\nیک'), '---\ntitle: x\n---\n\n![[a 2.png]]\n\n![[b 2.png]]\n\nیک');
  chooser(photo('x.heic', 'x', 'image/heic')); const ed = editor('یک|'), n = seen.notices.length; p.commands.image.editorCallback(ed, { file: note }); while (seen.notices.length === n) await tick(); assert.match(seen.notices.at(-1), /JPG یا PNG/); assert.equal(ed.getValue(), 'یک');
});

/** ویرایشگر ساختگی: مثل Obsidian همه‌ی تغییرها را روی متن اول حساب می‌کند. | جای مکان‌نماست. */
function editor(marked) {
  const at = marked.indexOf('|'), pos = n => { const l = text.slice(0, n).split('\n'); return { line: l.length - 1, ch: l.at(-1).length }; };
  let text = marked.replace('|', '');
  const off = ({ line, ch }) => { const l = text.split('\n'); assert.ok(line >= 0 && line < l.length && ch >= 0 && ch <= l[line].length, `جای بیرون از متن ${line}:${ch}`); return l.slice(0, line).reduce((n, x) => n + x.length + 1, 0) + ch; };
  return {
    getValue: () => text, getCursor: () => pos(at),
    replaceRange(t, from, to = from) { text = text.slice(0, off(from)) + t + text.slice(off(to)); },
    transaction({ changes }) {
      const c = changes.map(x => ({ a: off(x.from), b: off(x.to ?? x.from), t: x.text })).sort((x, y) => x.a - y.a || x.b - y.b);
      for (let i = 1; i < c.length; i++) assert.ok(c[i].a >= c[i - 1].b, 'تغییرها روی هم افتادند');
      for (const x of c.reverse()) text = text.slice(0, x.a) + x.t + text.slice(x.b);
    },
  };
}

test('ادامه‌ی مطلب هیچ جمله‌ای را نصف نمی‌کند و همیشه یکی است', async () => {
  blog({}); const { p, state } = await open(), put = t => { const ed = editor(t); p.commands.more.editorCallback(ed); return ed.getValue(); }, M = '%%more%%';
  for (const [from, to, why] of [
    ['یک\n|\nدو', `یک\n\n${M}\n\nدو`, 'سطر خالی'],
    ['یک\n\n|\n\nدو', `یک\n\n${M}\n\nدو`, 'میان دو سطر خالی'],
    ['یک|', `یک\n\n${M}`, 'آخر متن'],
    ['سطر |اول\nسطر دوم\n\nدو', `سطر اول\nسطر دوم\n\n${M}\n\nدو`, 'وسط پاراگراف'],
    ['یک\n\n|دو', `یک\n\n${M}\n\nدو`, 'سر پاراگراف'],
    ['---\ntitle: x\n---\n|یک\n\nدو', `---\ntitle: x\n---\nیک\n\n${M}\n\nدو`, 'سر اولین پاراگراف'],
    ['یک\n\n```js\na\n|\nb\n```\nدو', `یک\n\n\`\`\`js\na\n\nb\n\`\`\`\n\n${M}\n\nدو`, 'وسط کد'],
    ['یک|\n```js\na\n\nb\n```', `یک\n\n${M}\n\n\`\`\`js\na\n\nb\n\`\`\``, 'چسبیده به کد'],
    [`یک\n\n${M}\n\nدو|\n\nسه`, `یک\n\nدو\n\n${M}\n\nسه`, 'جابه‌جا شدن رو به پایین'],
    ['یک|\n\nدو\n\n<!--more-->', `یک\n\n${M}\n\nدو\n`, 'جابه‌جا شدن رو به بالا'],
    [`یک\n${M}\n|\nدو`, `یک\n\n${M}\n\nدو`, 'زیر نشانه‌ی قبلی'],
  ]) assert.equal(put(from), to, why);
  for (const same of ['---\nti|tle: x\n---\nیک', `یک\n\n%%mo|re%%\n\nدو`, '|\n\nیک']) assert.equal(put(same), same.replace('|', ''));
  assert.match(seen.notices.at(-1), /اول چند خط/);
  const items = []; state['editor-menu']({ addItem: f => { const i = { setTitle(t) { this.t = t; return this; }, setIcon() { return this; }, onClick(g) { this.g = g; return this; } }; f(i); items.push(i); } }, editor('یک|'), { file: new TFile('n.md', '') });
  assert.match(items[0].t, /ادامه‌ی مطلب/); assert.equal(items.length, 3);
});

test('ابزارهای درج و بلوک ترمینال', async () => {
  const { p } = await open(), put = (id, t) => { let r; p.commands[id].editorCallback({ getSelection: () => t, replaceSelection: x => { r = x; } }); return r; };
  assert.match(put('terminal', ''), /^```terminal title="terminal"\n\$ \n```\n$/);
  assert.equal(put('tip', 'یک\nدو'), '> [!tip] نکته\n> یک\n> دو\n');
  const el = new El(); p.blocks.terminal('~/blog $ ls -la\nfile', el);
  const [cmd, out] = el.kids[0].kids; assert.equal(cmd.kids[0].text, '~/blog $ '); assert.equal(cmd.kids[1].text, 'ls -la'); assert.equal(out.text, 'file');
  assert.equal(p.commands.publish.checkCallback(true), false, 'بدون یادداشت باز، فرمان پنهان است');
});
