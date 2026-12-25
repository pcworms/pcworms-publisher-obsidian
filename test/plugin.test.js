// روی خود main.js ساخته‌شده اجرا می‌شود، نه روی src؛ یعنی همان فایلی که نصب خواهد شد.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { createHash, createHmac } = require('node:crypto');
const { seen, El, TFile, MarkdownView, Publisher } = require('./obsidian.js');

const KEY = 'ali:s3cret-کلید', SITE = 'https://blog.test';
const tick = () => new Promise(r => setImmediate(r));

/** وبلاگ ساختگی: امضا را جدا از کد افزونه حساب می‌کند و پاسخ آماده می‌دهد. */
function blog(answers) {
  const got = [];
  seen.notices.length = seen.modals.length = 0;
  seen.request = async o => {
    if (!o.body) { got.push({ what: 'file', url: o.url, headers: o.headers }); const f = answers.files?.[o.url]; return { status: answers.files && f === undefined ? 404 : 200, text: f, arrayBuffer: Buffer.from(f ?? 'از سایت') }; }
    const h = o.headers, digest = createHash('sha256').update(o.body).digest('hex');
    const want = createHmac('sha256', KEY.slice(4)).update(`worm1\n${h['X-Worm-User']}\n${h['X-Worm-Time']}\n${h['X-Worm-Nonce']}\n${digest}`).digest('hex');
    assert.equal(h['X-Worm-Sign'], want, 'امضا');
    assert.ok(!JSON.stringify(o).includes(KEY.slice(4)), 'کلید نباید فرستاده شود');
    const { do: what, ...data } = JSON.parse(o.body);
    got.push({ what, data, url: o.url, nonce: h['X-Worm-Nonce'], time: +h['X-Worm-Time'] });
    const a = typeof answers[what] === 'function' ? answers[what](data) : answers[what];
    return { status: typeof a?.status === 'number' ? a.status : 200, get json() { return JSON.parse(a?.raw ?? JSON.stringify(a ?? {})); } };
  };
  return got;
}

async function open({ files = [], fm, embeds = [], saved = { site: SITE, key: KEY } } = {}) {
  const byPath = new Map(files.map(f => [f.path, f])), state = { fm };
  const app = {
    vault: {
      read: async f => f.data, readBinary: async f => f.data, createFolder: async p => byPath.set(p, {}),
      getAbstractFileByPath: p => byPath.get(p) ?? null, create: async (p, d) => { const f = new TFile(p, d); byPath.set(p, f); return f; },
      createBinary: async (p, d) => { assert.ok(!byPath.has(p), 'فایل والت بازنویسی شد'); const f = new TFile(p, Buffer.from(d)); byPath.set(p, f); files.push(f); return f; },
      process: async (f, fn) => { f.data = fn(f.data); }, getResourcePath: f => 'app://' + f.path,
    },
    workspace: { getActiveFile: () => state.active ?? null, getActiveViewOfType: () => state.view ?? null, on: (what, f) => { state[what] = f; }, getLeaf: () => state.leaf },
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

test('پیش‌نمایش: استایل و فونت سایت داخل صفحه می‌آید و پیوندها صفحه را عوض نمی‌کنند', async () => {
  const note = new TFile('n.md', 'متن'), page = host => `<!doctype html><base href="${host}/"><link rel="stylesheet" href="${host}/assets/style.css"><body><a href="#fn-1">۱</a><a href="/x/">x</a></body>`;
  const show = async (host, files) => { const got = blog({ preview: { html: page(host), slug: 'n', exists: false, unresolved: [] }, files }), { p } = await open(); await p.preview(note); const m = seen.modals.pop(); return { got, m, html: m.contentEl.all('iframe')[0].srcdoc }; };
  const css = '@font-face{src:url(fonts/a.woff) format("woff")}@font-face{src:url("fonts/b.woff")}i{background:url(img/c.png)}b{background:url("data:image/svg+xml,%3Csvg%3E")}u::after{content:"</style>$&"}';
  let r = await show('https://a.test', { 'https://a.test/assets/style.css': css, 'https://a.test/assets/fonts/a.woff': 'فونت' });
  assert.ok(!r.html.includes('<link') && !r.html.includes('</style>$&'), 'Obsidian جلوی <link> را می‌گیرد');
  assert.ok(r.html.includes(`url(data:font/woff;base64,${Buffer.from('فونت').toString('base64')})`)); assert.ok(r.html.includes('url("https://a.test/assets/fonts/b.woff")'), 'فونتی که نرسید'); assert.ok(r.html.includes('url(https://a.test/assets/img/c.png)')); assert.ok(r.html.includes('url("data:image/svg+xml,%3Csvg%3E")') && r.html.includes('<\\/style>$&'));
  assert.match(r.html, /<base target="_blank" href/); assert.match(r.html, /<a target="_self" href="about:srcdoc#fn-1">/); assert.match(r.html, /<a href="\/x\/">/); assert.doesNotMatch(r.m.contentEl.words, /ساده/);
  assert.deepEqual((await show('https://a.test', {})).got.map(g => g.what), ['preview'], 'بار دوم از حافظه');
  r = await show('https://b.test', {}); assert.match(r.m.contentEl.words, /ظاهر سایت بار نشد/); assert.match(r.html, /<body>/);
  r = await show('https://b.test', { 'https://b.test/assets/style.css': 'p{}' }); assert.ok(r.html.includes('<style>p{}</style>'), 'شکست به یاد نمی‌ماند');
});

test('نوشته‌ی جدید: عنوان می‌پرسد، قالب می‌گذارد و فایل موجود را بازنویسی نمی‌کند', async () => {
  const got = blog({}), { p, state, byPath } = await open(), names = () => [...byPath.keys()], view = Object.assign(new MarkdownView(), { editor: { offsetToPos: n => n, setCursor(n) { this.at = n; }, focus() { this.focused = true; } } });
  state.leaf = { view, async openFile(f, o) { this.file = f; this.mode = o.state.mode; } };
  const make = async (title, how) => { p.commands.new.callback(); const m = seen.modals.pop(); m.input.type(title); how(m); await tick(); await tick(); };
  await make('x', m => m.close()); await make('  ', m => m.button('بساز').click()); assert.deepEqual(names(), [], 'منصرف شد یا عنوان نداد');
  await make(' C#: "یک" / دو؟ ', m => m.input.key('Enter')); assert.deepEqual(names(), ['pcworms', 'pcworms/C یک دو؟.md']);
  const text = state.leaf.file.data; assert.ok(text.startsWith('---\ntitle: "C#: \\"یک\\" / دو؟"\nslug: ""\n')); assert.match(text, /\ndraft: false\n---\n/); assert.equal(text.match(/%%more%%/g).length, 1);
  assert.deepEqual([state.leaf.mode, view.editor.focused], ['source', true]); assert.match(text.slice(view.editor.at), /^\n\n%%more%%/, 'مکان‌نما بالای نشانه');
  assert.equal(text.replace(/^---[^]*?\n---\n/, '').replace(/%%more%%/, '').replace(/%%[^]*?%%/g, '').replace(/\s+/g, ' ').trim(), '## بخش اول ## جمع‌بندی', 'راهنماها همه یادداشت خصوصی‌اند');
  await make('C# یک دو؟', m => m.button('بساز').click()); await make('../..', m => m.button('بساز').click()); assert.deepEqual(names().slice(2), ['pcworms/C یک دو؟ 2.md', 'pcworms/نوشته.md']); assert.equal(byPath.get('pcworms/C یک دو؟.md').data, text);
  assert.equal(got.length, 0, 'چیزی به سایت فرستاده نمی‌شود');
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

test('پیش‌نویس: draft فرستاده می‌شود و یادداشت دیگر منتشرشده نیست', async () => {
  const note = new TFile('n.md', 'متن'), url = SITE + '/n/', reply = { slug: 'n', status: 'draft', message: 'از سایت برداشته شد.' };
  for (const draft of ['true', true, 'yes']) {
    const got = blog({ publish: reply }), { p, state } = await open({ fm: { slug: 'n', published: url, draft } }); await p.publish(note);
    assert.deepEqual([got[0].data.update, 'was' in got[0].data], [true, false]); assert.deepEqual(state.fm, { slug: 'n', draft });
  }
  const got = blog({ publish: { slug: 'n', status: 'published', url, message: 'منتشر شد.' } }), { p } = await open({ fm: { slug: 'n', published: url } }); await p.publish(note); assert.equal(got[0].data.was, 'published');
});

test('فرمان «برگرداندن به پیش‌نویس»', async () => {
  const note = new TFile('n.md', 'متن'), url = SITE + '/n/', fm = { slug: 'n', published: url };
  let got = blog({ publish: { slug: 'n', status: 'draft', message: 'از سایت برداشته شد.' } }), { p, state } = await open({ fm: { ...fm } });
  let go = p.draft(note); while (!seen.modals.length) await tick(); seen.modals.pop().button('نه').click(); await go; assert.equal(got.length, 0); assert.deepEqual(state.fm, fm, 'منصرف شد');
  go = p.draft(note); while (!seen.modals.length) await tick(); seen.modals.pop().button('پیش‌نویس کن').click(); await go; assert.deepEqual(state.fm, { slug: 'n', draft: true }); assert.equal(got.length, 1);
  got = blog({ publish: { status: 400, error: 'این یادداشت draft: true دارد' } }); ({ p, state } = await open({ fm: { ...fm } }));
  go = p.draft(note); while (!seen.modals.length) await tick(); seen.modals.pop().button('پیش‌نویس کن').click(); await assert.rejects(go, /draft/); assert.deepEqual(state.fm, fm, 'نرسید؛ یادداشت همان ماند');
});

test('نوشته‌ای که روی سایت پیش‌نویس شده بی‌پرسش دوباره منتشر نمی‌شود', async () => {
  const note = new TFile('n.md', 'متن'), url = SITE + '/n/', got = blog({ publish: d => d.was ? { status: 409, error: '«x» الان روی سایت نیست و پیش‌نویس است. اگر بفرستی دوباره منتشر می‌شود.' } : { slug: 'n', status: 'published', url, message: 'منتشر شد.' } });
  const { p } = await open({ fm: { slug: 'n', published: url } });
  let go = p.publish(note); while (!seen.modals.length) await tick(); seen.modals.pop().button('نه').click(); assert.equal(await go, false); assert.equal(got.length, 1);
  go = p.publish(note); while (!seen.modals.length) await tick(); seen.modals.pop().button('منتشر کن').click(); assert.equal(await go, true); assert.equal('was' in got.at(-1).data, false);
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
  let at = marked.indexOf('|'); const pos = n => { const l = text.slice(0, n).split('\n'); return { line: l.length - 1, ch: l.at(-1).length }; };
  let text = marked.replace('|', '');
  const off = ({ line, ch }) => { const l = text.split('\n'); assert.ok(line >= 0 && line < l.length && ch >= 0 && ch <= l[line].length, `جای بیرون از متن ${line}:${ch}`); return l.slice(0, line).reduce((n, x) => n + x.length + 1, 0) + ch; };
  return {
    getValue: () => text, getCursor: () => pos(at), posToOffset: off, offsetToPos: pos, setCursor: p => { at = off(p); }, get marked() { return text.slice(0, at) + '|' + text.slice(at); },
    replaceRange(t, from, to = from) { text = text.slice(0, off(from)) + t + text.slice(off(to)); },
    transaction({ changes }) {
      const c = changes.map(x => ({ a: off(x.from), b: off(x.to ?? x.from), t: x.text })).sort((x, y) => x.a - y.a || x.b - y.b);
      for (let i = 1; i < c.length; i++) assert.ok(c[i].a >= c[i - 1].b, 'تغییرها روی هم افتادند');
      for (const x of c.reverse()) text = text.slice(0, x.a) + x.t + text.slice(x.b);
    },
  };
}

test('ادامه‌ی مطلب همان‌جا می‌آید که مکان‌نماست و همیشه یکی است', async () => {
  blog({}); const { p, state } = await open(), put = t => { const ed = editor(t); p.commands.more.editorCallback(ed); return ed.getValue(); }, M = '%%more%%';
  for (const [from, to, why] of [
    ['یک\n|\nدو', `یک\n\n${M}\n\nدو`, 'سطر خالی'],
    ['یک\n\n|\n\nدو', `یک\n\n${M}\n\nدو`, 'میان دو سطر خالی'],
    ['یک|', `یک\n\n${M}\n`, 'آخر متن'],
    ['جمله‌ی اول.| جمله‌ی دوم.\n\nدو', `جمله‌ی اول. ${M} جمله‌ی دوم.\n\nدو`, 'وسط پاراگراف'],
    ['سطر او|ل\nسطر دوم\n\nدو', `سطر اول ${M}\nسطر دوم\n\nدو`, 'وسط کلمه'],
    ['سطر اول\n|سطر دوم', `سطر اول ${M}\nسطر دوم`, 'سر سطر دوم پاراگراف'],
    ['یک دو|\n\nسه', `یک دو\n\n${M}\n\nسه`, 'ته پاراگراف'],
    ['- یک\n- د|و سه\n- چهار', `- یک\n- دو ${M} سه\n- چهار`, 'وسط فهرست'],
    ['> یک| دو\n> سه', `> یک ${M} دو\n> سه`, 'وسط نقل قول'],
    ['## عن|وان\nمتن', `## عنوان\n\n${M}\n\nمتن`, 'عنوان نصف نمی‌شود'],
    [`یک %%more%% دو\n\nسه |چهار`, `یک دو\n\nسه ${M} چهار`, 'نشانه‌ی قبلی وسط پاراگراف بود'],
    ['یک `%%more%%` دو\n\n```\n%%more%%\n```\n\nسه| چهار', `یک \`%%more%%\` دو\n\n\`\`\`\n%%more%%\n\`\`\`\n\nسه ${M} چهار`, 'نشانه‌ی داخل کد متن است'],
    ['یک\n\n|دو', `یک\n\n${M}\n\nدو`, 'سر پاراگراف'],
    ['---\ntitle: x\n---\n|یک\n\nدو', `---\ntitle: x\n---\nیک\n\n${M}\n\nدو`, 'سر اولین پاراگراف'],
    ['یک\n\n```js\na\n|\nb\n```\nدو', `یک\n\n\`\`\`js\na\n\nb\n\`\`\`\n\n${M}\n\nدو`, 'وسط کد'],
    ['یک|\n```js\na\n\nb\n```', `یک\n\n${M}\n\n\`\`\`js\na\n\nb\n\`\`\``, 'چسبیده به کد'],
    [`یک\n\n${M}\n\nدو|\n\nسه`, `یک\n\nدو\n\n${M}\n\nسه`, 'جابه‌جا شدن رو به پایین'],
    ['یک|\n\nدو\n\n<!--more-->', `یک\n\n${M}\n\nدو\n\n`, 'جابه‌جا شدن رو به بالا'],
    [`یک\n${M}\n|\nدو`, `یک\n\n${M}\n\nدو`, 'زیر نشانه‌ی قبلی'],
  ]) assert.equal(put(from), to, why);
  const table = editor(''), T = '| الف | ب |\n|---|---|\n| ۱ | ۲ |'; let at = 4, text = T + '\nمتن'; Object.assign(table, { getValue: () => text, getCursor: () => 0, posToOffset: () => at, offsetToPos: n => n, setCursor() {}, transaction: ({ changes: [c] }) => { text = text.slice(0, c.from) + c.text + text.slice(c.to); } });
  p.commands.more.editorCallback(table); assert.equal(text, `${T}\n\n${M}\n\nمتن`, 'جدول نصف نمی‌شود');
  const ed = editor('یک| دو'); p.commands.more.editorCallback(ed); assert.equal(ed.marked, `یک ${M}| دو`, 'مکان‌نما بعد از نشانه');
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
