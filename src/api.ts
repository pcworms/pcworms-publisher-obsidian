import { requestUrl, type RequestUrlResponse } from 'obsidian';
import { sign } from './sign';

export interface Settings { site: string; key: string }
/** `path` پیوندی است که در متن پوشه هم دارد؛ سایت با آن می‌فهمد همان تصویر قبلی است یا عوض شده. */
export interface Asset { name: string; path?: string; data: string }
export interface Bundle { markdown: string; assets: Asset[] }

export interface PreviewResult { html: string; slug: string; exists: boolean; unresolved: string[] }
/** `status` را موتورهای پیش از پیش‌نویس نمی‌فرستند. */
export interface PublishResult { message: string; slug: string; url?: string; status?: 'draft' | 'scheduled' | 'published' | 'pending' }
export interface QueueItem { id: string; kind: string; name: string; on?: string; url?: string; text?: string }

/** هر درخواست و پاسخش؛ همان کارهایی که `src/Api.php` می‌شناسد. */
export interface Calls {
  whoami: [object, { id: string; role: string }];
  preview: [Bundle, PreviewResult];
  /** `was` می‌گوید این یادداشت خودش را منتشرشده می‌داند؛ اگر روی سایت پیش‌نویس شده باشد سرور اول می‌پرسد. */
  publish: [Bundle & { update: boolean; was?: 'published' }, PublishResult];
  delete: [{ slug: string }, { message: string }];
  queue: [object, { items: QueueItem[] }];
  moderate: [{ id: string; verdict: 'approve' | 'reject' }, { message: string }];
  /** `pages` فقط برای ویراستار پر است و موتورهای قدیمی آن را ندارند. */
  list: [object, { posts: { slug: string }[]; pages?: { slug: string }[] }];
  pull: [{ slug: string }, { markdown: string }];
  /** پیوند داخل یادداشت => نشانی روی سایت؛ موتورهای پیش از «تصویرهای یادداشت» این کار را ندارند. */
  media: [{ slug: string; links: string[] }, { found: Record<string, string> }];
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function call<K extends keyof Calls>(s: Settings, what: K, data: Calls[K][0]): Promise<Calls[K][1]> {
  const site = s.site.trim().replace(/\/+$/, ''), key = s.key.trim(), at = key.indexOf(':');
  if (at < 1) throw new Error('کلید نویسندگی را در تنظیمات افزونه بگذار.');
  if (!/^https:\/\//.test(site) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(site)) throw new Error('نشانی سایت باید https باشد.');
  const body = JSON.stringify({ do: what, ...data });
  let r: RequestUrlResponse;
  try { r = await requestUrl({ url: site + '/api/', method: 'POST', contentType: 'application/json', body, headers: await sign(key.slice(at + 1), key.slice(0, at), body), throw: false }); }
  catch { throw new Error('به سایت وصل نشد. اینترنت و نشانی سایت را بررسی کن.'); }
  let j;
  try { j = r.json; } catch { throw new Error(`پاسخ سایت خوانا نبود (${r.status}).`); }
  if (r.status !== 200) throw new ApiError(j?.error || `خطای ${r.status}`, r.status);
  return j;
}
