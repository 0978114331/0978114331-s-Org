import { parseSseBuffer } from '@/lib/sseParser';

export interface AiAttachmentPayload {
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'text';
  data: string;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: AiAttachmentPayload[];
}

export async function streamAssistantChat(params: {
  messages: AiChatMessage[];
  lang?: string;
  toolContext?: {
    slug: string;
    name?: string;
    description?: string | null;
  };
  signal?: AbortSignal;
  onChunk: (text: string) => void;
}): Promise<void> {
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: params.messages.map((m) => ({
        role: m.role,
        content: m.content,
        attachments: m.attachments?.map(({ name, mimeType, kind, data }) => ({
          name,
          mimeType,
          kind,
          data,
        })),
      })),
      lang: params.lang,
      toolContext: params.toolContext
        ? {
            slug: params.toolContext.slug,
            name: params.toolContext.name,
            description: params.toolContext.description ?? undefined,
          }
        : undefined,
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // Keep status-based message
    }
    throw new Error(message);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream')) {
    if (contentType.includes('application/json')) {
      const jsonBody = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(jsonBody.error || 'AI service returned an unexpected JSON response.');
    }
    throw new Error('AI API endpoint is unavailable on this preview. Please refresh or check that the app server is running.');
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Streaming is not supported by this browser.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, remainder } = parseSseBuffer(buffer);
    buffer = remainder;

    for (const evt of events) {
      if (evt.error) {
        throw new Error(evt.error);
      }
      if (evt.text) {
        params.onChunk(evt.text);
      }
    }
  }

  if (buffer.trim()) {
    const { events } = parseSseBuffer(buffer + '\n\n');
    for (const evt of events) {
      if (evt.error) {
        throw new Error(evt.error);
      }
      if (evt.text) {
        params.onChunk(evt.text);
      }
    }
  }
}

export async function runAiTool(params: {
  slug: string;
  name?: string;
  description?: string | null;
  input: string;
  attachments?: AiAttachmentPayload[];
  lang?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const response = await fetch('/api/ai/tool', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: params.slug,
      name: params.name,
      description: params.description ?? undefined,
      input: params.input,
      attachments: params.attachments?.map(({ name, mimeType, kind, data }) => ({
        name,
        mimeType,
        kind,
        data,
      })),
      lang: params.lang,
    }),
    signal: params.signal,
  });

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error('AI API endpoint is unavailable on this preview. Please refresh or check that the app server is running.');
  }

  const payload = (await response.json().catch(() => ({}))) as {
    output?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }

  if (!payload.output) {
    throw new Error('The AI service returned an empty response.');
  }

  return payload.output;
}
