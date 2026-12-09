import test from 'node:test';
import assert from 'node:assert/strict';
import { GET as healthGet } from './health.ts';
import { POST as chatPost } from './ai/chat.ts';
import { POST as toolPost } from './ai/tool.ts';

test('Vercel /api/health handler returns ok JSON', async () => {
  const res = await healthGet();
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ok: boolean; aiConfigured: boolean };
  assert.equal(body.ok, true);
  assert.equal(typeof body.aiConfigured, 'boolean');
});

test('Vercel /api/ai/chat handler validates empty payload and missing API key cleanly', async () => {
  const badRes = await chatPost(
    new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [] }),
    })
  );
  assert.equal(badRes.status, 400);

  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const missingKeyRes = await chatPost(
      new Request('http://localhost/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] }),
      })
    );
    assert.equal(missingKeyRes.status, 503);
  } finally {
    if (prevKey !== undefined) {
      process.env.GEMINI_API_KEY = prevKey;
    }
  }
});

test('Vercel /api/ai/tool handler validates empty input cleanly', async () => {
  const badRes = await toolPost(
    new Request('http://localhost/api/ai/tool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'ai-programming', input: '   ' }),
    })
  );
  assert.equal(badRes.status, 400);
});
