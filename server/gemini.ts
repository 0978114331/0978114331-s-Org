import process from 'node:process';
import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';
import {
  buildChatContents,
  buildGeminiParts,
  extractResponseText,
  getAssistantSystemInstruction,
  getToolSystemInstruction,
  isRateLimitOrTransientError,
} from './aiPrompts.ts';

const MODEL_CANDIDATES = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

export interface ToolChatContext {
  slug: string;
  name?: string;
  description?: string;
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function runWithModelFallback<T>(
  runner: (model: string) => Promise<T>
): Promise<T> {
  let lastError: unknown;
  for (let mIdx = 0; mIdx < MODEL_CANDIDATES.length; mIdx++) {
    const model = MODEL_CANDIDATES[mIdx];
    const maxAttempts = mIdx === 0 ? 2 : 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await runner(model);
      } catch (err) {
        lastError = err;
        if (!isRateLimitOrTransientError(err)) {
          throw err;
        }
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 650 * attempt));
        }
      }
    }
  }
  throw lastError;
}

export async function* streamChatReply(
  messages: unknown,
  lang?: string,
  toolContext?: ToolChatContext
): AsyncGenerator<string> {
  const ai = getClient();
  const contents = buildChatContents(messages);
  const systemInstruction = toolContext?.slug
    ? getToolSystemInstruction(
        toolContext.slug,
        toolContext.name,
        toolContext.description,
        lang
      )
    : getAssistantSystemInstruction(lang);

  let yieldedAny = false;
  let blockReason: string | undefined;
  let lastStreamError: unknown;

  for (let mIdx = 0; mIdx < MODEL_CANDIDATES.length; mIdx++) {
    const model = MODEL_CANDIDATES[mIdx];
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const stream = await ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
          },
        });

        for await (const chunk of stream) {
          const c = chunk as GenerateContentResponse;
          if (c.promptFeedback?.blockReason) {
            blockReason = String(c.promptFeedback.blockReason);
          }
          const text = extractResponseText(c);
          if (text) {
            yieldedAny = true;
            yield text;
          }
        }
        lastStreamError = undefined;
        break;
      } catch (err) {
        lastStreamError = err;
        if (yieldedAny || !isRateLimitOrTransientError(err)) {
          throw err;
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 650));
        }
      }
    }

    if (!lastStreamError) {
      break;
    }
  }

  if (lastStreamError) {
    throw lastStreamError;
  }

  if (!yieldedAny) {
    if (blockReason) {
      throw new Error(`The request could not be answered (${blockReason}). Please rephrase your message.`);
    }
    const fallback: GenerateContentResponse = await runWithModelFallback((model) =>
      ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
        },
      })
    );
    const fallbackText = extractResponseText(fallback).trim();
    if (fallbackText) {
      yield fallbackText;
    }
  }
}

export async function runToolPrompt(params: {
  slug: string;
  name?: string;
  description?: string;
  input: string;
  attachments?: unknown;
  lang?: string;
}): Promise<string> {
  const parts = buildGeminiParts(params.input ?? '', params.attachments);
  if (parts.length === 0) {
    throw new Error('Please enter your input or attach a file before running the tool.');
  }

  const ai = getClient();
  const systemInstruction = getToolSystemInstruction(
    params.slug,
    params.name,
    params.description,
    params.lang
  );

  const response: GenerateContentResponse = await runWithModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        systemInstruction,
      },
    })
  );

  const text = extractResponseText(response).trim();
  if (!text) {
    throw new Error('The AI model returned an empty response. Please try again.');
  }
  return text;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}
