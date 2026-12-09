import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { buildChatContents, mapGeminiError } from './server/aiPrompts.ts';
import { isGeminiConfigured, runToolPrompt, streamChatReply } from './server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, aiConfigured: isGeminiConfigured() });
  });

  app.post('/api/ai/chat', async (req, res) => {
    const { messages, lang, toolContext } = (req.body ?? {}) as {
      messages?: unknown;
      lang?: string;
      toolContext?: { slug?: string; name?: string; description?: string };
    };

    try {
      buildChatContents(messages);
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(400).json({ error: mapped.message, code: mapped.code });
      return;
    }

    if (!isGeminiConfigured()) {
      const mapped = mapGeminiError(new Error('GEMINI_API_KEY_MISSING'));
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const safeToolContext =
      toolContext && typeof toolContext.slug === 'string' && toolContext.slug.trim()
        ? {
            slug: toolContext.slug.trim(),
            name: typeof toolContext.name === 'string' ? toolContext.name : undefined,
            description:
              typeof toolContext.description === 'string' ? toolContext.description : undefined,
          }
        : undefined;

    try {
      for await (const chunk of streamChatReply(messages, lang, safeToolContext)) {
        res.write(`data: ${JSON.stringify({ text: chunk })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.write(`data: ${JSON.stringify({ error: mapped.message, code: mapped.code })}\n\n`);
      res.end();
    }
  });

  app.post('/api/ai/tool', async (req, res) => {
    const { slug, name, description, input, attachments, lang } = (req.body ?? {}) as {
      slug?: string;
      name?: string;
      description?: string;
      input?: string;
      attachments?: unknown;
      lang?: string;
    };

    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    if ((typeof input !== 'string' || !input.trim()) && !hasAttachments) {
      res.status(400).json({ error: 'Please enter your input or attach a file before running the tool.', code: 'BAD_REQUEST' });
      return;
    }

    try {
      const output = await runToolPrompt({
        slug: typeof slug === 'string' ? slug : 'ai-chat',
        name: typeof name === 'string' ? name : undefined,
        description: typeof description === 'string' ? description : undefined,
        input: typeof input === 'string' ? input : '',
        attachments,
        lang: typeof lang === 'string' ? lang : undefined,
      });
      res.json({ output });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`EDU server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
