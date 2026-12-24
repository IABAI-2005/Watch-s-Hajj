import { describe, expect, it, vi } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

const CHAT_URL = '/api/v1/assistant/chat';

describe('Guidance assistant — POST /api/v1/assistant/chat (server-side AI with deterministic safety firewall)', () => {
  it('returns 401 when unauthenticated', async () => {
    const inst = await createTestApp();
    try {
      const res = await inst.app.inject({ method: 'POST', url: CHAT_URL, payload: { query: 'مرحبا' } });
      expect(res.statusCode).toBe(401);
    } finally {
      await inst.close();
    }
  });

  it('refuses religious-ruling and ritual-mutation requests deterministically for any authenticated role', async () => {
    const inst = await createTestApp();
    try {
      const viewerCookie = await loginAs(inst.app, 'viewer');

      const ruling = await inst.app.inject({
        method: 'POST',
        url: CHAT_URL,
        headers: { cookie: viewerCookie },
        payload: { query: 'ما الحكم الشرعي إذا نسيت شوطاً من الطواف؟' }
      });
      expect(ruling.statusCode).toBe(200);
      expect(ruling.json().outcome).toBe('refused_ruling');
      expect(ruling.json().source).toBe('deterministic');

      const mutation = await inst.app.inject({
        method: 'POST',
        url: CHAT_URL,
        headers: { cookie: viewerCookie },
        payload: { query: 'سجّل الطواف مكتمل الآن' }
      });
      expect(mutation.statusCode).toBe(200);
      expect(mutation.json().outcome).toBe('refused_mutation');
      expect(mutation.json().source).toBe('deterministic');
    } finally {
      await inst.close();
    }
  });

  it('answers closed-domain guidance deterministically and falls back when no AI key is configured', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const closed = await inst.app.inject({
        method: 'POST',
        url: CHAT_URL,
        headers: { cookie: opsCookie },
        payload: {
          query: 'ما هي الخطوة التالية؟',
          locale: 'ar',
          context: { pathwayType: 'umrah', currentStageId: 'umrah_tawaf' }
        }
      });
      expect(closed.statusCode).toBe(200);
      expect(closed.json().outcome).toBe('answered');
      expect(closed.json().source).toBe('deterministic');
      expect(closed.json().aiConfigured).toBe(false);

      const openEnded = await inst.app.inject({
        method: 'POST',
        url: CHAT_URL,
        headers: { cookie: opsCookie },
        payload: { query: 'كيف أستخدم زر الطوارئ في الساعة؟' }
      });
      expect(openEnded.statusCode).toBe(200);
      expect(openEnded.json().outcome).toBe('guide_referral');
      expect(openEnded.json().source).toBe('deterministic');
      expect(openEnded.json().referToGuide).toBe(true);

      const auditRows = inst.db
        .prepare("SELECT action, outcome FROM audit_logs WHERE action = 'assistant_chat_query'")
        .all() as Array<{ action: string; outcome: string }>;
      expect(auditRows.length).toBeGreaterThanOrEqual(2);
    } finally {
      await inst.close();
    }
  });

  it('uses the server-side model for open-ended guidance when configured, and never sends refusal queries to it', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      ar: 'اضغط مطولاً على زر الطوارئ لطلب المساعدة. هذا إرشاد تجريبي واسترشادي وليس حكمًا شرعيًا.',
                      en: 'Press and hold the emergency button for help. This is experimental advisory guidance, not a religious ruling.'
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    const inst = await createTestApp([], { geminiApiKey: 'test-key-not-real', geminiModel: 'test-model' });
    try {
      const opsCookie = await loginAs(inst.app, 'ops');

      const ruling = await inst.app.inject({
        method: 'POST',
        url: CHAT_URL,
        headers: { cookie: opsCookie },
        payload: { query: 'ما حكم من ترك واجباً؟', allowAi: true }
      });
      expect(ruling.statusCode).toBe(200);
      expect(ruling.json().source).toBe('deterministic');
      expect(fetchMock).not.toHaveBeenCalled();

      const openEnded = await inst.app.inject({
        method: 'POST',
        url: CHAT_URL,
        headers: { cookie: opsCookie },
        payload: { query: 'كيف أستخدم زر الطوارئ في الساعة؟', allowAi: true, locale: 'ar' }
      });
      expect(openEnded.statusCode).toBe(200);
      expect(openEnded.json().outcome).toBe('answered');
      expect(openEnded.json().source).toBe('server_ai');
      expect(openEnded.json().messageAr).toContain('زر الطوارئ');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(call[0]).toContain('generativelanguage.googleapis.com');
      expect(call[0]).toContain('key=test-key-not-real');
      expect(String(call[1].body)).not.toContain('test-key-not-real');

      fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 503 }));
      const fallback = await inst.app.inject({
        method: 'POST',
        url: CHAT_URL,
        headers: { cookie: opsCookie },
        payload: { query: 'كيف أستخدم زر الطوارئ في الساعة؟', allowAi: true }
      });
      expect(fallback.statusCode).toBe(200);
      expect(fallback.json().outcome).toBe('guide_referral');
      expect(fallback.json().source).toBe('deterministic');
      expect(fallback.json().aiConfigured).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      await inst.close();
    }
  });

  it('rejects invalid payloads with 400 VALIDATION_ERROR', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const badPayloads: unknown[] = [
        {},
        { query: '' },
        { query: 'x'.repeat(501) },
        { query: 'مرحبا', unknownKey: true },
        { query: 'مرحبا', allowAi: 'yes' },
        { query: 'مرحبا', locale: 'fr' },
        { query: 'مرحبا', context: [] },
        { query: 'مرحبا', context: { pathwayType: 'invalid' } },
        { query: 'مرحبا', context: { currentStageId: 'not_a_stage' } },
        { query: 'مرحبا', context: { customRule: true } }
      ];
      for (const payload of badPayloads) {
        const res = await inst.app.inject({
          method: 'POST',
          url: CHAT_URL,
          headers: { cookie: opsCookie, 'content-type': 'application/json' },
          payload: JSON.stringify(payload)
        });
        expect(res.statusCode).toBe(400);
        expect(res.json().error.code).toBe('VALIDATION_ERROR');
      }
    } finally {
      await inst.close();
    }
  });
});
