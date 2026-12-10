import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createHmac } from 'crypto';

const update = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: () => ({ from: () => ({ update: (...a: unknown[]) => { update(...a); return { eq: () => ({ is: async () => ({}) }) }; } }) }) }));
vi.mock('@/lib/emailUnsubscribe', () => ({ recordUnsubscribe: vi.fn() }));

const key = Buffer.from('whook-test-secret');
const sign = (id: string, ts: string, body: string) => `v1,${createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64')}`;
const req = (body: string, headers: Record<string, string>) => new Request('https://x/api/webhooks/resend', { method: 'POST', body, headers }) as never;

describe('Resend webhook (R5 opens)', () => {
  beforeEach(() => { process.env.RESEND_WEBHOOK_SECRET = `whsec_${key.toString('base64')}`; update.mockClear(); });
  const body = JSON.stringify({ type: 'email.opened', data: { email_id: 're_123' } });
  it('rejects an unsigned or forged request and writes nothing', async () => {
    const { POST } = await import('./route');
    const ts = String(Math.floor(Date.now() / 1000));
    expect((await POST(req(body, {}))).status).toBe(400);
    expect((await POST(req(body, { 'svix-id': 'm1', 'svix-timestamp': ts, 'svix-signature': 'v1,AAAA' }))).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
  it('records an open when the signature is right', async () => {
    const { POST } = await import('./route');
    const ts = String(Math.floor(Date.now() / 1000));
    const res = await POST(req(body, { 'svix-id': 'm1', 'svix-timestamp': ts, 'svix-signature': sign('m1', ts, body) }));
    expect(res.status).toBe(200);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
