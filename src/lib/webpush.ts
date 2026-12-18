export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface Vapid {
  publicKey: string;
  privateKey: string;
  subject: string;
}
interface Payload {
  title: string;
  body: string;
  url: string;
  image: string | null;
}

const utf8 = new TextEncoder();
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

function decode(value: string, size: number) {
  if (!/^[\w-]+$/.test(value)) throw new Error('Chave inválida');
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  if (bytes.length !== size) throw new Error('Tamanho de chave inválido');
  return bytes;
}

export function validEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\#]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      url.pathname.length > 1 && (['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(url.hostname)
        || /^([a-z0-9-]+\.)+notify\.windows\.com$/.test(url.hostname));
  } catch { return false; }
}

const curve = { name: 'ECDH', namedCurve: 'P-256' };
export async function subscriptionKeys({ p256dh, auth }: Pick<Subscription, 'p256dh' | 'auth'>) {
  const point = decode(p256dh, 65);
  const key = await crypto.subtle.importKey('raw', point, curve, false, []);
  return { point, key, secret: decode(auth, 16) };
}

async function hkdf(input: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bits: number) {
  const key = await crypto.subtle.importKey('raw', input, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bits));
}

async function encrypt(subscription: Subscription, payload: Payload) {
  const ua = await subscriptionKeys(subscription);
  const pair = await crypto.subtle.generateKey(curve, true, ['deriveBits']);
  const sender = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: ua.key }, pair.privateKey, 256);
  const info = new Uint8Array([...utf8.encode('WebPush: info\0'), ...ua.point, ...sender]);
  const ikm = await hkdf(new Uint8Array(shared), ua.secret, info, 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, utf8.encode('Content-Encoding: aes128gcm\0'), 128);
  const iv = await hkdf(ikm, salt, utf8.encode('Content-Encoding: nonce\0'), 96);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // Registro único, com delimitador final 0x02 e sem preenchimento.
  const plain = utf8.encode(JSON.stringify(payload) + '\x02');
  if (plain.length > 3994) throw new Error('Alerta muito longo');
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  // Cabeçalho RFC 8188 com rs=4096 em ordem de rede.
  return new Uint8Array([...salt, 0, 0, 16, 0, sender.length, ...sender, ...new Uint8Array(encrypted)]);
}

async function authorization(endpoint: string, vapid: Vapid) {
  const point = decode(vapid.publicKey, 65);
  if (point[0] !== 4) throw new Error('Chave VAPID inválida');
  const key = await crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', x: encode(point.slice(1, 33)), y: encode(point.slice(33)), d: vapid.privateKey,
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (data: object) => encode(utf8.encode(JSON.stringify(data)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: vapid.subject };
  const jwt = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part(claims);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8.encode(jwt));
  return `vapid t=${jwt}.${encode(new Uint8Array(signature))}, k=${vapid.publicKey}`;
}

export async function sendPush(subscription: Subscription, payload: Payload, vapid: Vapid): Promise<number> {
  if (!validEndpoint(subscription.endpoint)) throw new Error('Destino inválido');
  const response = await fetch(subscription.endpoint, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: await authorization(subscription.endpoint, vapid),
      TTL: '86400', Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
    },
    body: await encrypt(subscription, payload),
  });
  await response.body?.cancel().catch(() => {});
  return response.status;
}
