import type { PautaPayload } from './editorial-validator';
import { editorialText } from './editorial-review';

const encoder = new TextEncoder();
const lifetime = 30 * 60 * 1000;
const toHex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

// JSON canônico (chaves ordenadas): o Postgres (jsonb) reordena as chaves ao guardar o estado do piloto,
// e a assinatura não pode depender dessa ordem.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

function approvedContent(draft: Partial<PautaPayload>, expires: number) {
  return encoder.encode(JSON.stringify(['op-editorial-v2', expires, canonical(editorialText(draft))]));
}

function importKey(secret: string) {
  return crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']
  );
}

export async function signEditorialApproval(draft: Partial<PautaPayload>, secret: string) {
  const expires = Date.now() + lifetime;
  const signature = await crypto.subtle.sign('HMAC', await importKey(secret), approvedContent(draft, expires));
  return `${expires}.${toHex(signature)}`;
}

export async function verifyEditorialApproval(draft: Partial<PautaPayload>, token: unknown, secret: string) {
  const match = typeof token === 'string' ? /^(\d{13})\.([0-9a-f]{64})$/.exec(token) : null;
  if (!match) return false;
  const expires = Number(match[1]);
  if (expires < Date.now() || expires > Date.now() + lifetime) return false;
  const bytes = Uint8Array.from(match[2].match(/../g) ?? [], (pair) => parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', await importKey(secret), bytes, approvedContent(draft, expires));
}
