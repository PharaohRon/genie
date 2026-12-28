// Removes secrets and personal details before anything is analysed or saved.

const SECRET_KEY = /(pass(word|wd)?|secret|token|auth|bearer|credential|session|csrf|xsrf|api_?key|access_?key|signature|jwt|otp|ssn|card_?number|cvv|cookie)/i;
const PERSONAL_KEY = /^(e_?mail(_?address)?|phone(_?number)?|mobile_?number|first_?name|last_?name|full_?name|address(_?line)?_?\d?|street|post_?code|zip(_?code)?|dob|date_?of_?birth|birth_?date|ip(_?address)?|latitude|longitude)$/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const JWT = /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g;
const LONG_TOKEN = /\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,}\b/g;
const CARD = /\b\d(?:[ -]?\d){14,15}\b/g;

export const HIDDEN = '[hidden]';

export function redactText(text) {
  return String(text)
    .replace(JWT, HIDDEN)
    .replace(EMAIL, HIDDEN)
    .replace(CARD, HIDDEN)
    .replace(LONG_TOKEN, HIDDEN);
}

export const isSensitiveKey = (key) => SECRET_KEY.test(key) || PERSONAL_KEY.test(key);

/** Deep copy with sensitive values replaced. Keys are kept, they are the evidence. */
export function redactValue(value, key = '', depth = 0) {
  if (depth > 12) return null;
  if (value === null || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 500).map((v) => redactValue(v, key, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k.replace(JWT, HIDDEN).replace(EMAIL, HIDDEN), redactValue(v, k, depth + 1)]));
  }
  if (isSensitiveKey(key)) return HIDDEN;
  return typeof value === 'string' ? redactText(value) : value;
}

export function redactUrl(raw) {
  try {
    const u = new URL(raw);
    u.username = '';
    u.password = '';
    u.hash = '';
    for (const [k, v] of [...u.searchParams]) {
      const clean = isSensitiveKey(k) ? HIDDEN : redactText(v);
      if (clean !== v) u.searchParams.set(k, clean);
    }
    return u.toString();
  } catch {
    return redactText(raw);
  }
}
