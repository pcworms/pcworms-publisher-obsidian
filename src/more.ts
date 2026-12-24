import { Notice, type Editor, type EditorChange } from 'obsidian';

/** نشانه‌ی «ادامه‌ی مطلب». چون میان %% است، در حالت خواندن Obsidian دیده نمی‌شود. */
const MORE = '%%more%%';
const WORDS = '\\s*(?:read ?)?more\\s*|\\s*ادامه(?:(?:\\u200c?ی)? مطلب)?\\s*';
const MARK = new RegExp(`^ {0,3}(?:%%(?:${WORDS})%%|<!--(?:${WORDS})-->) *$`, 'i');   // همان که سایت می‌شناسد

/**
 * نشانه را می‌گذارد، بدون اینکه جمله‌ای نصف شود: وسط پاراگراف یا بلوک کد، بعد از آن؛ سر پاراگراف، پیش از آن.
 * هر نوشته یک نشانه دارد؛ نشانه‌ی قبلی به جای تازه می‌آید.
 */
export function putMore(ed: Editor) {
  const lines = ed.getValue().split('\n'), full = (i: number) => !!lines[i]?.trim();
  let { line, ch } = ed.getCursor('to');

  const top = lines[0].trim() === '---' ? lines.findIndex((l, i) => i > 0 && l.trim() === '---') : -1;
  if (line <= top) { new Notice('اول مکان‌نما را داخل متن بگذار، پایین‌تر از مشخصات.'); return; }

  const old: number[] = [];
  let fence = '', start = 0, inside = false;
  for (let i = top + 1; i < lines.length; i++) {
    const m = lines[i].match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) { if (line >= start && line <= i) { line = i; inside = true; } fence = ''; }
    } else if (m) { fence = m[1]; start = i; } else if (MARK.test(lines[i])) old.push(i);
  }
  const bare = !lines.slice(top + 1, line).some(l => l.trim());   // بالای مکان‌نما هنوز متنی نیست
  if (bare && !full(line)) { new Notice('متن بالای نشانه روی کارت می‌آید؛ اول چند خط بنویس، بعد نشانه را زیرش بگذار.'); return; }
  if (old.includes(line)) { new Notice('نشانه‌ی «ادامه‌ی مطلب» همین‌جاست.'); return; }

  let text = MORE;
  if (!inside && !bare && full(line) && !lines[line].slice(0, ch).trim() && !full(line - 1)) { ch = 0; text += '\n\n'; }
  else if (full(line)) {
    if (!inside) while (full(line + 1) && !old.includes(line + 1) && !/^ {0,3}(`{3,}|~{3,})/.test(lines[line + 1])) line++;
    ch = lines[line].length; text = '\n\n' + text + (full(line + 1) ? '\n' : '');
  } else { ch = 0; text = (full(line - 1) ? '\n' : '') + text + (full(line + 1) ? '\n' : ''); }

  const changes: EditorChange[] = old.map(i => {
    const last = i === lines.length - 1, blank = !last && !full(i + 1) && !full(i - 1) && line !== i + 1 && i + 1 < lines.length - 1;
    return last ? { from: { line: Math.max(0, i - 1), ch: i ? lines[i - 1].length : 0 }, to: { line: i, ch: lines[i].length }, text: '' } : { from: { line: i, ch: 0 }, to: { line: i + (blank ? 2 : 1), ch: 0 }, text: '' };
  });
  changes.push({ from: { line, ch }, text });
  ed.transaction({ changes });
  new Notice(old.length ? 'نشانه‌ی «ادامه‌ی مطلب» به اینجا آمد.' : 'متن بالای این خط روی کارت می‌آید و بقیه با دکمه‌ی «ادامه‌ی مطلب» باز می‌شود.', 7000);
}
