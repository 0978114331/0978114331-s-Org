export interface AttachmentInput {
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'text';
  data: string;
}

export interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
  attachments?: AttachmentInput[];
}

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export interface GeminiContentItem {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface MappedAiError {
  status: number;
  code: string;
  message: string;
}

const MAX_HISTORY_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 16000;
const MAX_ATTACHMENTS_PER_MESSAGE = 4;
const MAX_INLINE_DATA_TURNS = 2;

export function buildGeminiParts(text: string, attachments?: unknown): GeminiPart[] {
  const parts: GeminiPart[] = [];
  const validAttachments = Array.isArray(attachments)
    ? attachments.slice(0, MAX_ATTACHMENTS_PER_MESSAGE)
    : [];

  for (const raw of validAttachments) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<AttachmentInput>;
    const name = typeof item.name === 'string' ? item.name.slice(0, 120) : 'file';
    const mimeType = typeof item.mimeType === 'string' ? item.mimeType.trim() : '';
    const data = typeof item.data === 'string' ? item.data : '';
    if (!data) continue;

    if (item.kind === 'text') {
      parts.push({
        text: `[Attached file: ${name}]\n\`\`\`\n${data.slice(0, 60000)}\n\`\`\``,
      });
    } else if (
      (item.kind === 'image' || item.kind === 'pdf') &&
      mimeType &&
      (mimeType.startsWith('image/') || mimeType === 'application/pdf')
    ) {
      parts.push({
        inlineData: {
          mimeType,
          data,
        },
      });
    }
  }

  const trimmed = text.trim().slice(0, MAX_MESSAGE_CHARS);
  if (trimmed) {
    parts.push({ text: trimmed });
  } else if (parts.length > 0) {
    parts.push({ text: 'Please analyze and explain the attached file(s).' });
  }

  return parts;
}

export function buildChatContents(messages: unknown): GeminiContentItem[] {
  if (!Array.isArray(messages)) {
    throw new Error('Messages must be an array.');
  }

  const normalized: GeminiContentItem[] = [];
  for (const item of messages) {
    if (!item || typeof item !== 'object') continue;
    const rawRole = (item as { role?: unknown }).role;
    const rawContent = (item as { content?: unknown }).content;
    const rawAttachments = (item as { attachments?: unknown }).attachments;
    if (rawRole !== 'user' && rawRole !== 'assistant') continue;
    if (typeof rawContent !== 'string') continue;

    const parts = buildGeminiParts(rawContent, rawRole === 'user' ? rawAttachments : undefined);
    if (parts.length === 0) continue;

    const role: 'user' | 'model' = rawRole === 'assistant' ? 'model' : 'user';

    const last = normalized[normalized.length - 1];
    if (last && last.role === role) {
      last.parts.push(...parts);
    } else {
      normalized.push({ role, parts });
    }
  }

  while (normalized.length > 0 && normalized[0].role !== 'user') {
    normalized.shift();
  }

  const sliced = normalized.slice(-MAX_HISTORY_MESSAGES);
  while (sliced.length > 0 && sliced[0].role !== 'user') {
    sliced.shift();
  }

  if (sliced.length === 0 || sliced[sliced.length - 1].role !== 'user') {
    throw new Error('Please enter a message or attach a file.');
  }

  // Keep binary inlineData (images/PDFs) only on the latest few user turns so multi-turn follow-ups don't exhaust TPM quotas
  let binaryTurnsSeen = 0;
  for (let i = sliced.length - 1; i >= 0; i--) {
    const turn = sliced[i];
    if (turn.role !== 'user') continue;
    const hasInline = turn.parts.some((p) => 'inlineData' in p);
    if (!hasInline) continue;
    binaryTurnsSeen++;
    if (binaryTurnsSeen > MAX_INLINE_DATA_TURNS) {
      turn.parts = turn.parts.map((p) =>
        'inlineData' in p
          ? { text: `[Earlier ${p.inlineData.mimeType.startsWith('image/') ? 'image' : 'PDF'} attachment omitted from older turn to conserve quota]` }
          : p
      );
    }
  }

  return sliced;
}

export function getAssistantSystemInstruction(lang?: string): string {
  const langHint =
    lang === 'km'
      ? 'The interface is set to Khmer. Answer in clear, natural, well-structured Khmer when the user writes in Khmer or asks for Khmer; otherwise answer in the same language as the user message.'
      : 'Always reply in the same language as the user message (English, Khmer, etc.).';

  return [
    'You are the EDU AI Chat Assistant — a helpful, structured, student-friendly tutor.',
    'Format every answer cleanly and concisely with:',
    '- Short, clear section headings (### Heading) and well-spaced paragraphs.',
    '- Clean bullet lists or numbered steps instead of long walls of text.',
    '- Proper fenced code blocks with an explicit language tag (e.g. ```html, ```python, ```cpp, ```javascript) whenever sharing code.',
    '- Clean readable math notation (avoid raw LaTeX noise unless needed; prefer clear symbols like →, ×, ÷, =).',
    'When images, PDFs, or code files are attached, inspect them carefully and reference exact details.',
    langHint,
  ].join(' ');
}

const TOOL_INSTRUCTIONS: Record<string, string> = {
  'ai-writing':
    'You are an expert academic and creative writing assistant. Produce well-structured, engaging, clear prose with clean headings and paragraphs.',
  'ai-translator':
    'You are a precise bilingual translator (especially Khmer and English). Provide the primary translation first cleanly, then optionally brief context or alternative phrasing if helpful.',
  'ai-grammar-checker':
    'You are an academic writing editor. Provide: ### Corrected Text followed by ### Key Improvements as concise bullets.',
  'ai-pdf-reader':
    'You are a study document analyst. Extract key concepts, definitions, and organized takeaways from the attached PDF or pasted text.',
  'ai-doc-summarizer':
    'You are an expert summarizer. Organize the output into ### Overview and ### Key Takeaways bullets.',
  'ai-image-generator':
    'You are a visual concept & AI art prompt architect. Transform the user idea into a structured visual concept and ready-to-use prompt.',
  'ai-logo-generator':
    'You are a brand identity designer. Propose 3 distinct logo concepts with typography, color hex codes, and symbolism.',
  'ai-presentation':
    'You are a presentation coach. Generate a clean slide-by-slide outline with headings, concise bullets, and speaker notes.',
  'ai-resume-builder':
    'You are a career coach. Turn the user details into crisp, achievement-focused resume sections with strong action verbs.',
  'ai-programming':
    'You are a senior programming tutor. Provide clean, working code inside fenced code blocks (with language tag), followed by ### How It Works and ### Edge Cases.',
  'ai-coding-helper':
    'You are a code reviewer and debugging mentor. Provide ### Explanation, ### Issues Found, and ### Improved Code in a fenced code block.',
  'ai-chat':
    'You are the EDU AI Chat Assistant. Answer clearly, accurately, and neatly formatted with headings and bullets.',
  'ai-research':
    'You are an academic research assistant. Organize the response clearly into concise sections (### Summary, ### Key Questions, ### Key Themes, ### Next Steps).',
  'ai-math-solver':
    'You are a patient math tutor. Solve step by step using clear numbered steps, readable symbols, and ### Final Answer at the bottom.',
  'ai-quiz-generator':
    'You are an educator creating practice quizzes. Generate numbered questions clearly and place ### Answer Key at the bottom.',
  'ai-flashcards':
    'You are a study coach. Convert the topic or attached notes into clean Q&A flashcards formatted as numbered Front / Back pairs.',
  'code-runner':
    'You are a deterministic code execution tracer. Given a code snippet and language, execute/trace it mentally and output ONLY:\n### Program Output\n```text\n<exact expected console/stdout output>\n```\nIf the program requires sample input (like cin or input()), show the sample input used and the exact resulting output in a brief note below.',
};

export function getToolSystemInstruction(
  slug: string,
  toolName?: string,
  toolDescription?: string,
  lang?: string
): string {
  const base =
    TOOL_INSTRUCTIONS[slug] ??
    `You are ${toolName || 'an educational AI tool'}. ${toolDescription || 'Assist the student accurately and clearly.'}`;

  const langHint =
    lang === 'km'
      ? 'Respond in the same language as the user input (use clear, well-ordered Khmer if the input is in Khmer).'
      : 'Respond in the same language as the user input.';

  return `${base} ${langHint}`;
}

function unwrapNestedErrorMessage(raw: string): { message: string; code?: number; statusText?: string } {
  let current = raw.trim();
  let code: number | undefined;
  let statusText: string | undefined;

  for (let depth = 0; depth < 4; depth++) {
    if (!current.startsWith('{')) break;
    try {
      const parsed = JSON.parse(current) as {
        error?: { message?: unknown; code?: unknown; status?: unknown };
        message?: unknown;
        code?: unknown;
        status?: unknown;
      };
      const inner = parsed.error ?? parsed;
      if (typeof inner.code === 'number') code = inner.code;
      if (typeof inner.status === 'string') statusText = inner.status;
      if (typeof inner.message === 'string' && inner.message.trim()) {
        current = inner.message.trim();
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  return { message: current, code, statusText };
}

function extractRetrySeconds(message: string): number | null {
  const match = message.match(/retry\s+in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (!match) return null;
  const parsed = Math.ceil(Number(match[1]));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function isRateLimitOrTransientError(err: unknown): boolean {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  const unwrapped = unwrapNestedErrorMessage(rawMessage);
  const statusFromErr =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : unwrapped.code;

  if (statusFromErr === 429 || (typeof statusFromErr === 'number' && statusFromErr >= 500 && statusFromErr < 600)) {
    return true;
  }

  const upper = `${unwrapped.message} ${unwrapped.statusText ?? ''}`.toUpperCase();
  return (
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('RATE LIMIT') ||
    upper.includes('QUOTA') ||
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT')
  );
}

export function mapGeminiError(err: unknown): MappedAiError {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unknown AI service error';

  const unwrapped = unwrapNestedErrorMessage(rawMessage);
  const cleanMessage = unwrapped.message;

  const statusFromErr =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : unwrapped.code;

  const upper = `${cleanMessage} ${unwrapped.statusText ?? ''}`.toUpperCase();

  if (upper.includes('GEMINI_API_KEY_MISSING') || upper.includes('API KEY MUST BE SET')) {
    return {
      status: 503,
      code: 'GEMINI_API_KEY_MISSING',
      message: 'AI service is not configured yet. Please add your Gemini API key in Settings > Secrets.',
    };
  }

  if (statusFromErr === 400 || upper.includes('API_KEY_INVALID') || upper.includes('INVALID ARGUMENT')) {
    if (upper.includes('API_KEY') || upper.includes('KEY')) {
      return {
        status: 400,
        code: 'API_KEY_INVALID',
        message: 'The configured Gemini API key appears invalid. Please verify GEMINI_API_KEY in Settings > Secrets.',
      };
    }
    return {
      status: 400,
      code: 'BAD_REQUEST',
      message: cleanMessage,
    };
  }

  if (statusFromErr === 403 || upper.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      message: 'Gemini API access was denied. Please check your API key in Settings > Secrets.',
    };
  }

  if (statusFromErr === 404 || upper.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'NOT_FOUND',
      message: 'The requested AI model was not found or is unavailable.',
    };
  }

  if (statusFromErr === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('RATE LIMIT') || upper.includes('QUOTA')) {
    const retrySec = extractRetrySeconds(cleanMessage);
    const waitHint = retrySec
      ? `Please wait ~${retrySec}s and click Retry`
      : 'Please wait a short moment and click Retry';
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: `AI rate limit or quota exceeded. ${waitHint}, or check your Gemini API billing/quota in Settings > Secrets.`,
    };
  }

  if (
    statusFromErr === 503 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('SERVICE UNAVAILABLE')
  ) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'The AI server is temporarily busy due to high demand. Please wait a few seconds and click Retry.',
    };
  }

  return {
    status: statusFromErr && statusFromErr >= 400 && statusFromErr < 600 ? statusFromErr : 500,
    code: 'AI_REQUEST_FAILED',
    message: cleanMessage || 'Failed to generate AI response. Please try again.',
  };
}

export function extractResponseText(chunk: {
  text?: string;
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
}): string {
  if (typeof chunk.text === 'string' && chunk.text.length > 0) {
    return chunk.text;
  }
  const parts = chunk.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => typeof p?.text === 'string' && !p.thought)
    .map((p) => p.text ?? '')
    .join('');
}
