import { isGeminiConfigured } from '../server/gemini.ts';

export async function GET(): Promise<Response> {
  return Response.json({
    ok: true,
    aiConfigured: isGeminiConfigured(),
  });
}
