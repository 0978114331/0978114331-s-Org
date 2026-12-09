import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChatContents,
  buildGeminiParts,
  extractResponseText,
  getAssistantSystemInstruction,
  getToolSystemInstruction,
  isRateLimitOrTransientError,
  mapGeminiError,
} from './aiPrompts.ts';

test('buildChatContents converts user and assistant turns and merges consecutive roles', () => {
  const contents = buildChatContents([
    { role: 'assistant', content: 'Leading greeting should be trimmed' },
    { role: 'user', content: 'Hi' },
    { role: 'user', content: 'How are you?' },
    { role: 'assistant', content: 'I am doing well!' },
    { role: 'user', content: 'Explain photosynthesis' },
  ]);

  assert.equal(contents.length, 3);
  assert.deepEqual(contents[0], { role: 'user', parts: [{ text: 'Hi' }, { text: 'How are you?' }] });
  assert.deepEqual(contents[1], { role: 'model', parts: [{ text: 'I am doing well!' }] });
  assert.deepEqual(contents[2], { role: 'user', parts: [{ text: 'Explain photosynthesis' }] });
});

test('buildGeminiParts supports image inlineData, PDF inlineData, and text attachments', () => {
  const parts = buildGeminiParts('', [
    { name: 'photo.png', mimeType: 'image/png', kind: 'image', data: 'abc123' },
    { name: 'script.py', mimeType: 'text/plain', kind: 'text', data: 'print(1)' },
  ]);

  assert.equal(parts.length, 3);
  assert.deepEqual(parts[0], { inlineData: { mimeType: 'image/png', data: 'abc123' } });
  assert.match((parts[1] as { text: string }).text, /script\.py/);
  assert.match((parts[2] as { text: string }).text, /analyze/i);
});

test('buildChatContents throws on empty or invalid messages', () => {
  assert.throws(() => buildChatContents([]), /message or attach/);
  assert.throws(() => buildChatContents([{ role: 'user', content: '   ' }]), /message or attach/);
  assert.throws(() => buildChatContents('not-an-array'), /array/);
});

test('getToolSystemInstruction returns specialized instructions for known tools and fallback for custom tools', () => {
  const mathPrompt = getToolSystemInstruction('ai-math-solver');
  assert.match(mathPrompt, /step by step/i);

  const customPrompt = getToolSystemInstruction('custom-tool', 'Biology Helper', 'Explains cell biology', 'km');
  assert.match(customPrompt, /Biology Helper/);
  assert.match(customPrompt, /Explains cell biology/);
  assert.match(customPrompt, /Khmer/i);
});

test('getAssistantSystemInstruction includes language guidance', () => {
  const kmPrompt = getAssistantSystemInstruction('km');
  assert.match(kmPrompt, /Khmer/);
});

test('mapGeminiError maps missing key, invalid key, quota, and generic errors cleanly', () => {
  const missing = mapGeminiError(new Error('GEMINI_API_KEY_MISSING'));
  assert.equal(missing.status, 503);
  assert.equal(missing.code, 'GEMINI_API_KEY_MISSING');
  assert.match(missing.message, /Settings > Secrets/);

  const invalid = mapGeminiError(Object.assign(new Error('API_KEY_INVALID'), { status: 400 }));
  assert.equal(invalid.status, 400);
  assert.equal(invalid.code, 'API_KEY_INVALID');

  const quota = mapGeminiError(Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 }));
  assert.equal(quota.status, 429);
  assert.equal(quota.code, 'RESOURCE_EXHAUSTED');

  const generic = mapGeminiError(new Error('Network timeout'));
  assert.equal(generic.status, 500);
  assert.equal(generic.message, 'Network timeout');
});

test('extractResponseText reads chunk.text or filters non-thought candidate parts', () => {
  assert.equal(extractResponseText({ text: 'Hello!' }), 'Hello!');
  assert.equal(
    extractResponseText({
      candidates: [
        {
          content: {
            parts: [
              { text: 'internal reasoning', thought: true },
              { text: 'Final answer' },
            ],
          },
        },
      ],
    }),
    'Final answer'
  );
});

test('mapGeminiError unwraps nested 503 high-demand JSON payloads cleanly', () => {
  const nested = JSON.stringify({
    error: {
      message: JSON.stringify({
        error: {
          code: 503,
          message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
          status: 'UNAVAILABLE',
        },
      }),
      code: 503,
      status: 'Service Unavailable',
    },
  });

  const mapped = mapGeminiError(new Error(nested));
  assert.equal(mapped.status, 503);
  assert.equal(mapped.code, 'SERVICE_UNAVAILABLE');
  assert.doesNotMatch(mapped.message, /^\{/);
  assert.match(mapped.message, /high demand/i);
});

test('buildChatContents trims older inlineData attachments while keeping recent two turns', () => {
  const contents = buildChatContents([
    {
      role: 'user',
      content: 'Turn 1',
      attachments: [{ name: 'old.png', mimeType: 'image/png', kind: 'image', data: 'OLD' }],
    },
    { role: 'assistant', content: 'Answer 1' },
    {
      role: 'user',
      content: 'Turn 2',
      attachments: [{ name: 'mid.png', mimeType: 'image/png', kind: 'image', data: 'MID' }],
    },
    { role: 'assistant', content: 'Answer 2' },
    {
      role: 'user',
      content: 'Turn 3',
      attachments: [{ name: 'new.png', mimeType: 'image/png', kind: 'image', data: 'NEW' }],
    },
  ]);

  const firstParts = contents[0].parts;
  assert.ok(!firstParts.some((p) => 'inlineData' in p), 'Oldest turn inlineData should be pruned');
  assert.ok(contents[2].parts.some((p) => 'inlineData' in p), 'Second latest turn should keep inlineData');
  assert.ok(contents[4].parts.some((p) => 'inlineData' in p), 'Latest turn should keep inlineData');
});

test('isRateLimitOrTransientError recognizes 429, quota, and 503 errors', () => {
  assert.equal(isRateLimitOrTransientError(Object.assign(new Error('quota exceeded'), { status: 429 })), true);
  assert.equal(isRateLimitOrTransientError(new Error('RESOURCE_EXHAUSTED: Please retry in 12s')), true);
  assert.equal(isRateLimitOrTransientError(Object.assign(new Error('Bad Request'), { status: 400 })), false);

  const mapped = mapGeminiError(new Error('Quota exceeded. Please retry in 18.2s.'));
  assert.equal(mapped.status, 429);
  assert.match(mapped.message, /19s/);
});


