import { buildChatContents, mapGeminiError } from '../../server/aiPrompts.ts';
import { isGeminiConfigured, streamChatReply } from '../../server/gemini.ts';

export async function POST(request: Request): Promise<Response> {
  let body: {
    messages?: unknown;
    lang?: string;
    toolContext?: { slug?: string; name?: string; description?: string };
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: 'Invalid JSON request body.', code: 'BAD_REQUEST' }, { status: 400 });
  }

  try {
    buildChatContents(body.messages);
  } catch (err) {
    const mapped = mapGeminiError(err);
    return Response.json({ error: mapped.message, code: mapped.code }, { status: 400 });
  }

  if (!isGeminiConfigured()) {
    const mapped = mapGeminiError(new Error('GEMINI_API_KEY_MISSING'));
    return Response.json({ error: mapped.message, code: mapped.code }, { status: mapped.status });
  }

  const safeToolContext =
    body.toolContext && typeof body.toolContext.slug === 'string' && body.toolContext.slug.trim()
      ? {
          slug: body.toolContext.slug.trim(),
          name: typeof body.toolContext.name === 'string' ? body.toolContext.name : undefined,
          description:
            typeof body.toolContext.description === 'string'
              ? body.toolContext.description
              : undefined,
        }
      : undefined;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of streamChatReply(body.messages, body.lang, safeToolContext)) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: chunk })}\n\n`));
        }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
      } catch (err) {
        const mapped = mapGeminiError(err);
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: mapped.message, code: mapped.code })}\n\n`)
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
