const hex = (b: ArrayBuffer | Uint8Array): string => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const utf8 = (s: string) => new TextEncoder().encode(s);

/** امضای درخواست. خود کلید هرگز فرستاده نمی‌شود. طرف دیگر این قرارداد `src/Auth.php` در موتور وبلاگ است. */
export async function sign(key: string, user: string, body: string): Promise<Record<string, string>> {
  const time = String(Math.floor(Date.now() / 1000)), nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const k = await crypto.subtle.importKey('raw', utf8(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = hex(await crypto.subtle.digest('SHA-256', utf8(body)));
  return {
    'X-Worm-User': user,
    'X-Worm-Time': time,
    'X-Worm-Nonce': nonce,
    'X-Worm-Sign': hex(await crypto.subtle.sign('HMAC', k, utf8(`worm1\n${user}\n${time}\n${nonce}\n${digest}`))),
  };
}
