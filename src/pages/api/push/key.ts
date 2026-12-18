import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../lib/env';
import { respond } from '../../../lib/push-api';

export const GET: APIRoute = ({ locals }) => {
  const publicKey = getRuntimeEnv(locals, 'VAPID_PUBLIC_KEY');
  return publicKey ? respond({ publicKey }) : respond({ ok: false }, 503);
};
