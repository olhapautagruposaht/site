import type { APIRoute } from 'astro';
import { getServiceSupabase, NOINDEX_HEADERS } from './admin-auth';
import { subscriptionKeys, validEndpoint } from './webpush';

export const respond = (data: object, status = 200) => Response.json(data, { status, headers: NOINDEX_HEADERS });

const limit = 4096;
export function subscriptionRoute(action: 'subscribe' | 'unsubscribe'): APIRoute {
  return async ({ request, locals }) => {
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
      return respond({ ok: false }, 415);
    }
    if (!request.body) return respond({ ok: false }, 400);
    if (Number(request.headers.get('content-length')) > limit) return respond({ ok: false }, 413);
    let endpoint: string;
    let keys: { p256dh: string; auth: string } | undefined;
    try {
      const reader = request.body.getReader();
      const bytes = new Uint8Array(limit);
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.length > limit) {
          await reader.cancel();
          return respond({ ok: false }, 413);
        }
        bytes.set(value, size);
        size += value.length;
      }
      const data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
      if (!validEndpoint(data?.endpoint)) return respond({ ok: false }, 400);
      endpoint = data.endpoint;
      if (action === 'subscribe') {
        const { p256dh, auth } = data.keys;
        if (typeof p256dh !== 'string' || typeof auth !== 'string') return respond({ ok: false }, 400);
        keys = { p256dh, auth };
        await subscriptionKeys(keys);
      }
    } catch {
      return respond({ ok: false }, 400);
    }
    const { client } = getServiceSupabase(locals);
    if (!client) return respond({ ok: false }, 503);
    const table = client.from('push_subscriptions');
    const { error } = keys
      ? await table.upsert({ endpoint, ...keys, failures: 0 }, { onConflict: 'endpoint' })
      : await table.delete().eq('endpoint', endpoint);
    return error ? respond({ ok: false }, 500) : respond({ ok: true });
  };
}
