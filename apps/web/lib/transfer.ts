/**
 * 다른 기기로 옮기기: 내 데이터를 브라우저에서 AES-GCM으로 암호화해 서버에는 읽을 수 없는 덩어리만 맡기고,
 * 키는 링크의 # 뒤(서버로 가지 않는 부분)에만 둔다.
 */
export const TRANSFER_HOURS = 24;
/** 서버가 받는 암호문 크기 상한 (base64url 글자 수) */
export const TRANSFER_MAX_CHARS = 280_000;
/** 링크 모양: /#t=<id>.<key> */
export const TRANSFER_HASH = /^#t=([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;
/**
 * 로그인해야 쓰는 곳에서는 옮기기 링크(/#t=…)·조건 공유 링크(/#s=…)를 열면 로그인 화면을 거친다. 주소 끝(복호화 키·조건)은 서버로 보내면 안 되므로
 * 로그인 화면이 이 탭의 sessionStorage에 잠시 두고, 로그인 뒤 첫 화면의 <head> 스크립트(layout.tsx)가 주소에 되돌려 놓고 지운다
 */
export const PENDING_HASH_KEY = 'homeready.pendingHash';
/** 맡겨 둘 주소 끝: 옮기기 링크, 조건 공유 링크, 지도·단지 페이지의 '이 값으로 살 수 있나 보기'(#price=) */
export const KEEP_HASH = /^#(t|s|price)=/;

const toB64u = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64u = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
};

/** 암호화: 암호문(iv + 본문)과 키를 base64url로 */
export async function seal(text: string): Promise<{ data: string; key: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)));
  const all = new Uint8Array(iv.length + ct.length);
  all.set(iv);
  all.set(ct, iv.length);
  return { data: toB64u(all), key: toB64u(raw) };
}

/** 복호화. 키가 틀리거나 바뀐 암호문이면 예외 */
export async function unseal(data: string, key: string): Promise<string> {
  const all = fromB64u(data);
  const k = await crypto.subtle.importKey('raw', fromB64u(key), 'AES-GCM', false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, k, all.subarray(12));
  return new TextDecoder().decode(pt);
}
