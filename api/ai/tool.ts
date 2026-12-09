import { mapGeminiError } from '../../server/aiPrompts.ts';
import { runToolPrompt } from '../../server/gemini.ts';

export async function POST(request: Request): Promise<Response> {
  let body: {
    slug?: string;
    name?: string;
    description?: string;
    input?: string;
    attachments?: unknown;
    lang?: string;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: 'Invalid JSON request body.', code: 'BAD_REQUEST' }, { status: 400 });
  }

  const hasAttachments = Array.isArray(body.attachments) && body.attachments.length > 0;
  if ((typeof body.input !== 'string' || !body.input.trim()) && !hasAttachments) {
    return Response.json(
      {
        error: 'Please enter your input or attach a file before running the tool.',
        code: 'BAD_REQUEST',
      },
      { status: 400 }
    );
  }

  try {
    const output = await runToolPrompt({
      slug: typeof body.slug === 'string' ? body.slug : 'ai-chat',
      name: typeof body.name === 'string' ? body.name : undefined,
      description: typeof body.description === 'string' ? body.description : undefined,
      input: typeof body.input === 'string' ? body.input : '',
      attachments: body.attachments,
      lang: typeof body.lang === 'string' ? body.lang : undefined,
    });
    return Response.json({ output });
  } catch (err) {
    const mapped = mapGeminiError(err);
    return Response.json({ error: mapped.message, code: mapped.code }, { status: mapped.status });
  }
}
