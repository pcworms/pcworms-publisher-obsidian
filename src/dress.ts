import { arrayBufferToBase64, requestUrl } from 'obsidian';

const SHEET = /<link rel="stylesheet" href="([^"]+)">/;
const ready = new Map<string, string>();   // تا Obsidian باز است دوباره گرفته نمی‌شود

async function get(url: string, headers = {}) {
  const r = await requestUrl({ url, headers, throw: false });
  if (r.status !== 200) throw new Error(`${url}: ${r.status}`);
  return r;
}

/** استایل سایت با فونت‌هایش، همه در یک متن. */
async function sheet(url: string) {
  let css = (await get(url, { 'Cache-Control': 'no-cache' })).text;
  const files = new Set([...css.matchAll(/url\(["']?(?!data:|#)([^"')]+)["']?\)/g)].map(m => m[1]));
  for (const f of files) {
    const at = new URL(f, url).href, font = f.match(/\.(woff2?)$/i);
    // فونتی که نرسید مهم نیست؛ متن با فونت سیستم دیده می‌شود
    const to = font ? await get(at).then(r => `data:font/${font[1].toLowerCase()};base64,${arrayBufferToBase64(r.arrayBuffer)}`, () => at) : at;
    css = css.split(f).join(to);
  }
  return css.replace(/<\//g, '<\\/');   // از <style> بیرون نزند
}

/**
 * Obsidian نمی‌گذارد قاب پیش‌نمایش استایل و فونت را خودش از سایت بگیرد؛ پس افزونه می‌گیرد و داخل صفحه می‌گذارد.
 * پیوندها هم صفحه‌ی پیش‌نمایش را عوض نمی‌کنند؛ فقط فهرست مطلب و پانویس در همان صفحه جابه‌جا می‌شوند.
 * @returns `plain` یعنی استایل نرسید و صفحه ساده دیده می‌شود.
 */
export async function dress(html: string): Promise<{ html: string; plain: boolean }> {
  html = html.replace('<base ', '<base target="_blank" ').replace(/ href="#/g, ' target="_self" href="about:srcdoc#');
  const url = html.match(SHEET)?.[1];
  if (!url) return { html, plain: false };
  try {
    const css = ready.get(url) ?? await sheet(url);
    ready.set(url, css);
    return { html: html.replace(SHEET, () => `<style>${css}</style>`), plain: false };
  } catch { return { html, plain: true }; }
}
