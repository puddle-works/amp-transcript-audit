/**
 * Masks strings that look like tokens or keys, so findings never hold them.
 *
 * Known token formats are matched directly. Other runs of 32 or more token
 * characters are masked only when they mix upper case, lower case and digits
 * and have high entropy, so git SHAs, UUIDs, paths and Amp IDs survive.
 *
 * @module
 */

/** What a masked value is replaced with. */
export const MASK = "[masked]";

const KNOWN: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
];

/** `Bearer x`, `Basic x`: keep the scheme, mask the value. */
const SCHEME = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g;

/** Words that, anywhere in a name, mark its value as secret. */
const SECRET_WORDS = new Set([
  "key",
  "keys",
  "apikey",
  "token",
  "tokens",
  "secret",
  "secrets",
  "pass",
  "passwd",
  "password",
  "passphrase",
  "pwd",
  "auth",
  "authorization",
  "credential",
  "credentials",
]);

/** Whether a name holds a secret word, as a whole word (so not author or monkey). */
export function secretName(name: string): boolean {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .some((w) => SECRET_WORDS.has(w.toLowerCase()));
}

/** After a secret name: `=v`, `: v`, `": "v"`. */
const AFTER_NAME = /^(["']?)(\s*[=:]\s*)(["']?)([^\s"',;&|}]{4,})\3/;

/** After a secret flag: ` v`. */
const AFTER_FLAG = /^(\s+)(["']?)([^\s"'<>|&;-][^\s"']{3,})\2/;

/** Masks the value after each name or flag that holds a secret word. */
function maskNamedValues(text: string): string {
  const names = /-{0,2}[A-Za-z][A-Za-z0-9_.-]*/g;
  let out = "";
  let from = 0;
  for (const m of text.matchAll(names)) {
    const start = m.index ?? 0;
    if (start < from || !secretName(m[0])) continue;
    const end = start + m[0].length;
    const rest = text.slice(end);
    const named = AFTER_NAME.exec(rest);
    if (named && named[4] !== MASK) {
      const [, q1, sep, q2] = named;
      out += text.slice(from, end) + `${q1}${sep}${q2}${MASK}${q2}`;
      from = end + named[0].length;
      continue;
    }
    const flag = m[0].startsWith("-") ? AFTER_FLAG.exec(rest) : null;
    if (flag && flag[3] !== MASK) {
      const [, space, q] = flag;
      out += text.slice(from, end) + `${space}${q}${MASK}${q}`;
      from = end + flag[0].length;
    }
  }
  return out + text.slice(from);
}

function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** Returns the text with every token- or key-like string replaced by {@link MASK}. */
export function mask(text: string): string {
  let out = text;
  for (const re of KNOWN) out = out.replace(re, MASK);
  out = out.replace(SCHEME, (_m, scheme: string) => `${scheme} ${MASK}`);
  out = maskNamedValues(out);
  return out.replace(/[A-Za-z0-9+_=-]{32,}/g, (m) => {
    if (/^[a-z]+_[0-9A-HJKMNP-TV-Z]{26}$/.test(m)) return m;
    const mixed = /[a-z]/.test(m) && /[A-Z]/.test(m) && /[0-9]/.test(m);
    return mixed && entropy(m) > 4.3 ? MASK : m;
  });
}
