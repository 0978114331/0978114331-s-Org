import process from 'node:process';
import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';
import {
  buildChatContents,
  buildGeminiParts,
  extractResponseText,
  getAssistantSystemInstruction,
  getToolSystemInstruction,
} from './aiPrompts.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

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

function isRetryableError(err: unknown): boolean {
  const status =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 0;
  if (status >= 500 && status < 600) return true;
  const msg = err instanceof Error ? err.message.toUpperCase() : String(err ?? '').toUpperCase();
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('HIGH DEMAND') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isRetryableError(err) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 700 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

export async function* streamChatReply(
  messages: unknown,
  lang?: string
): AsyncGenerator<string> {
  const ai = getClient();
  const contents = buildChatContents(messages);
  const systemInstruction = getAssistantSystemInstruction(lang);

  let yieldedAny = false;
  let blockReason: string | undefined;
  let lastStreamError: unknown;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const stream = await ai.models.generateContentStream({
        model: GEMINI_MODEL,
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
      if (yieldedAny || !isRetryableError(err) || attempt === 3) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 700 * Math.pow(2, attempt - 1)));
    }
  }

  if (lastStreamError) {
    throw lastStreamError;
  }

  if (!yieldedAny) {
    if (blockReason) {
      throw new Error(`The request could not be answered (${blockReason}). Please rephrase your message.`);
    }
    const fallback: GenerateContentResponse = await withRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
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

  const response: GenerateContentResponse = await withRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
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
