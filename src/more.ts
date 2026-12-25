import { Notice, type Editor } from 'obsidian';

/** نشانه‌ی «ادامه‌ی مطلب». چون میان %% است، در حالت خواندن Obsidian دیده نمی‌شود. */
const MORE = '%%more%%';
const WORDS = '\\s*(?:read ?)?more\\s*|\\s*ادامه(?:(?:\\u200c?ی)? مطلب)?\\s*', MARK = `(?:%%(?:${WORDS})%%|<!--(?:${WORDS})-->)`;   // همان که سایت می‌شناسد
const AT = '\uE000';   // جای مکان‌نما، وقتی متن دست می‌خورد
const FENCE = /^ {0,3}(`{3,}|~{3,})/, SOLID = /^\s*(?:#{1,6} |\|)/;   // عنوان و جدول از وسط نصف نمی‌شوند
const OLD = () => new RegExp(`(^ {0,3}(\`{3,}|~{3,})[\\s\\S]*?^ {0,3}\\2[\`~]* *${AT}?$|\`[^\`\\n]+\`)|(\\n*^ {0,3}${AT}?${MARK} *${AT}? *$\\n*)| ?${AT}?${MARK}${AT}?`, 'gim');
/** نشانه‌های قبلی را برمی‌دارد؛ آنچه داخل کد نوشته شده متن است و می‌ماند. */
const clean = (s: string) => s.replace(OLD(), (all, code, _fence, line) => code ? all : (line ? '\n\n' : '') + (all.includes(AT) ? AT : ''));
const head = (s: string) => s.split('\n', 1)[0], tail = (s: string) => s.slice(s.lastIndexOf('\n') + 1);

/**
 * نشانه را دقیقا همان‌جا می‌گذارد که مکان‌نماست، حتی وسط پاراگراف؛ فقط کلمه، کد، عنوان و جدول را نصف نمی‌کند.
 * ته پاراگراف در خط خودش می‌آید. نوشته یک نشانه دارد و قبلی برداشته می‌شود. null یعنی بالای مکان‌نما متنی نیست.
 * همین تابع در ویرایشگر پنل هم هست (theme/assets/editor.js در مخزن وبلاگ).
 */
export function cut(text: string, at: number): { text: string; at: number } | null {
  for (const m of text.matchAll(new RegExp(MARK, 'gi'))) if (at > m.index && at < m.index + m[0].length) at = m.index + m[0].length;   // داخل خود نشانه‌ی قبلی
  const [L, R] = clean(text.slice(0, at) + AT + text.slice(at)).split(AT); let l = text.startsWith('\n') ? L : L.replace(/^\n+/, ''), r = R, own = false;
  if (!l.trim()) {   // سر اولین پاراگراف: بعد از خودش
    if (!head(r).trim()) return null;
    const m = r.match(/\n[ \t]*(?:\n|$)/), i = m ? m.index! : r.length; l += r.slice(0, i); r = r.slice(i);
  }
  if (tail(l).trim() && FENCE.test(tail(l) + head(r))) { const n = head(r); l += n; r = r.slice(n.length); }   // روی خود ```
  let fence = ''; for (const x of l.split('\n')) { const m = x.match(FENCE); if (m) fence = !fence ? m[1] : m[1][0] === fence[0] && m[1].length >= fence.length ? '' : fence; }
  if (fence) {   // داخل کد: بعد از آن
    const m = r.match(new RegExp(`^ {0,3}${fence[0]}{${fence.length},} *$`, 'm')), i = m ? m.index! + m[0].length : r.length; l += r.slice(0, i); r = r.slice(i); own = true;
  } else {
    const line = tail(l), up = tail(l.replace(/[ \t]*\n$/, ''));
    if (SOLID.test(line)) {
      do { const n = head(r); l += n; r = r.slice(n.length); if (!/^\n\s*\|/.test(r) || !/^\s*\|/.test(tail(l))) break; l += '\n'; r = r.slice(1); } while (true);
      own = true;
    } else if (!line.trim()) own = !up.trim() || !head(r).trim() || [up, head(r)].some(x => SOLID.test(x) || FENCE.test(x));   // سطر خالی یا سر پاراگراف
    else { if (/\S$/.test(l) && /^\S/.test(r)) { const w = r.match(/^\S+/)![0]; l += w; r = r.slice(w.length); } own = /^[ \t]*(?:\n[ \t]*(?:\n|$)|$)/.test(r) || FENCE.test(r.replace(/^[ \t]*\n/, '')); }
  }
  const soft = !own && /\n[ \t]*$/.test(l); l = l.trimEnd();
  if (own || !r.trim()) { r = r.replace(/^(?:[ \t]*\n)+/, '').replace(/^[ \t]+$/, ''); l += '\n\n' + MORE; return { text: l + (r ? '\n\n' + r : '\n'), at: l.length }; }
  l += ' ' + MORE; r = soft ? '\n' + r : /^[ \t]*\n/.test(r) ? r.replace(/^[ \t]+/, '') : ' ' + r.trimStart();
  return { text: l + r, at: l.length };
}

export function putMore(ed: Editor) {
  const all = ed.getValue(), top = all.match(/^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/)?.[0].length ?? 0, at = ed.posToOffset(ed.getCursor('to'));
  if (at < top) { new Notice('اول مکان‌نما را داخل متن بگذار، پایین‌تر از مشخصات.'); return; }
  const r = cut(all.slice(top), at - top);
  if (!r) { new Notice('متن بالای نشانه روی کارت می‌آید؛ اول چند خط بنویس، بعد نشانه را زیرش بگذار.'); return; }
  const to = all.slice(0, top) + r.text;
  if (to.trimEnd() === all.trimEnd()) { new Notice('نشانه‌ی «ادامه‌ی مطلب» همین‌جاست.'); return; }
  let a = 0, b = 0; while (a < all.length && all[a] === to[a]) a++; while (b < all.length - a && b < to.length - a && all[all.length - 1 - b] === to[to.length - 1 - b]) b++;
  ed.transaction({ changes: [{ from: ed.offsetToPos(a), to: ed.offsetToPos(all.length - b), text: to.slice(a, to.length - b) }] });   // یک تغییر، پس یک بار «برگشت»
  ed.setCursor(ed.offsetToPos(top + r.at));
  new Notice('متن بالای این نشانه روی کارت می‌آید و بقیه با دکمه‌ی «ادامه‌ی مطلب» باز می‌شود.', 7000);
}
