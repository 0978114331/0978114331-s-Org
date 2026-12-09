import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Play, Terminal, Eye, X, Loader2 } from 'lucide-react';
import {
  highlightLine,
  isBrowserRunnableLanguage,
  type SyntaxTokenType,
} from '@/lib/syntaxHighlight';
import { runAiTool } from '@/lib/aiClient';
import { useLang } from '@/context/LanguageContext';

const TOKEN_CLASSES: Record<SyntaxTokenType, string> = {
  keyword: 'text-violet-400 font-medium',
  string: 'text-emerald-400',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300',
  tag: 'text-sky-400',
  attr: 'text-cyan-300',
  function: 'text-blue-300',
  operator: 'text-rose-300',
  plain: 'text-slate-100',
};

function buildJsSandboxDoc(code: string, runId: string): string {
  const escaped = JSON.stringify(code);
  return `<!doctype html>
<html>
<body>
<script>
(function() {
  var logs = [];
  function send(type, payload) {
    parent.postMessage({ source: 'edu-code-runner', runId: ${JSON.stringify(runId)}, type: type, payload: payload }, '*');
  }
  function fmt(v) {
    if (typeof v === 'string') return v;
    try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); }
  }
  console.log = function() {
    var line = Array.prototype.slice.call(arguments).map(fmt).join(' ');
    logs.push(line);
  };
  console.warn = console.log;
  console.info = console.log;
  console.error = function() {
    var line = 'Error: ' + Array.prototype.slice.call(arguments).map(fmt).join(' ');
    logs.push(line);
  };
  try {
    var code = ${escaped};
    var result = (new Function(code))();
    if (result !== undefined && logs.length === 0) {
      logs.push(fmt(result));
    }
    send('result', logs.join('\\n') || '(Executed with no console output)');
  } catch (err) {
    send('error', err && err.message ? err.message : String(err));
  }
})();
</script>
</body>
</html>`;
}

function buildCssPreviewDoc(cssCode: string): string {
  return `<!doctype html>
<html>
<head>
<style>
body { font-family: system-ui, sans-serif; padding: 20px; margin: 0; background: #f8fafc; color: #0f172a; }
${cssCode}
</style>
</head>
<body>
  <div class="card box container wrapper">
    <h1>Heading Preview</h1>
    <p>Sample paragraph showing your CSS styles applied cleanly.</p>
    <button class="btn button primary">Sample Button</button>
  </div>
</body>
</html>`;
}

export default function CodeBlock({
  language,
  code,
}: {
  language: string;
  code: string;
}) {
  const { lang } = useLang();
  const isKm = lang === 'km';
  const [copied, setCopied] = useState(false);
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [runOutput, setRunOutput] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [sandboxSrcDoc, setSandboxSrcDoc] = useState<string | null>(null);
  const runIdRef = useRef<string>('');

  const mode = isBrowserRunnableLanguage(language);
  const lines = code.split('\n');

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const data = event.data as {
        source?: string;
        runId?: string;
        type?: string;
        payload?: string;
      } | null;
      if (!data || data.source !== 'edu-code-runner' || data.runId !== runIdRef.current) {
        return;
      }
      setRunning(false);
      if (data.type === 'error') {
        setRunError(data.payload || 'Execution error');
      } else {
        setRunOutput(data.payload || '');
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  }

  async function handleRun() {
    setRunnerOpen(true);
    setRunOutput(null);
    setRunError(null);
    setSandboxSrcDoc(null);

    if (mode === 'html') {
      setSandboxSrcDoc(code);
      return;
    }

    if (mode === 'css') {
      setSandboxSrcDoc(buildCssPreviewDoc(code));
      return;
    }

    if (mode === 'js') {
      const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      runIdRef.current = runId;
      setRunning(true);
      setSandboxSrcDoc(buildJsSandboxDoc(code, runId));
      return;
    }

    setRunning(true);
    try {
      const output = await runAiTool({
        slug: 'code-runner',
        input: `Language: ${language || 'text'}\n\nCode:\n\`\`\`${language}\n${code}\n\`\`\``,
        lang,
      });
      setRunOutput(output);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Unable to run code.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-slate-800 bg-slate-950 text-slate-100 shadow-soft">
      {/* Code Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-2 bg-slate-900/90 border-b border-slate-800">
        <span className="text-xs font-mono font-medium text-slate-400 uppercase tracking-wide whitespace-nowrap">
          {language || 'code'}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            aria-label={isKm ? 'ចម្លងកូដ' : 'Copy code'}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">{isKm ? 'បានចម្លង' : 'Copied'}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>{isKm ? 'ចម្លង' : 'Copy'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold bg-brand-600 text-white hover:bg-brand-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            aria-label={isKm ? 'ដំណើរការកូដ' : 'Run code'}
          >
            {running ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : mode === 'html' || mode === 'css' ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>
              {mode === 'html' || mode === 'css'
                ? isKm
                  ? 'មើលលទ្ធផល'
                  : 'Preview'
                : isKm
                  ? 'ដំណើរការ'
                  : 'Run'}
            </span>
          </button>
        </div>
      </div>

      {/* Syntax-Highlighted Code */}
      <div className="overflow-x-auto p-4 font-mono text-[13px] leading-6">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => {
              const tokens = highlightLine(line, language);
              return (
                <tr key={idx} className="hover:bg-white/[0.03]">
                  <td className="select-none pr-4 text-right text-xs text-slate-600 tabular-nums w-8 align-top">
                    {idx + 1}
                  </td>
                  <td className="whitespace-pre align-top">
                    {tokens.map((tok, tIdx) => (
                      <span key={tIdx} className={TOKEN_CLASSES[tok.type]}>
                        {tok.value}
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Live Preview / Output Panel */}
      {runnerOpen && (
        <div className="border-t border-slate-800 bg-slate-900/70">
          <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800/80">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
              {mode === 'html' || mode === 'css' ? (
                <Eye className="w-3.5 h-3.5 text-sky-400" />
              ) : (
                <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              )}
              {mode === 'html' || mode === 'css'
                ? isKm
                  ? 'ផ្ទាំងបង្ហាញលទ្ធផល'
                  : 'Live Preview'
                : mode === 'js'
                  ? isKm
                    ? 'លទ្ធផល JavaScript'
                    : 'Console Output'
                  : isKm
                    ? 'លទ្ធផលសាកល្បង (AI Trace)'
                    : 'Simulated Run Output'}
            </span>
            <button
              type="button"
              onClick={() => setRunnerOpen(false)}
              className="rounded-md p-1 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label={isKm ? 'បិទផ្ទាំងលទ្ធផល' : 'Close output'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {(mode === 'html' || mode === 'css') && sandboxSrcDoc !== null && (
            <div className="bg-white">
              <iframe
                title="Live HTML/CSS Preview"
                sandbox="allow-scripts"
                srcDoc={sandboxSrcDoc}
                className="w-full h-64 border-0"
              />
            </div>
          )}

          {mode === 'js' && sandboxSrcDoc !== null && (
            <iframe
              title="JavaScript Sandbox Runner"
              sandbox="allow-scripts"
              srcDoc={sandboxSrcDoc}
              className="hidden"
            />
          )}

          {running && (
            <div className="px-4 py-3 text-xs text-slate-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-400" />
              <span>{isKm ? 'កំពុងដំណើរការ...' : 'Running...'}</span>
            </div>
          )}

          {runError && (
            <div className="px-4 py-3 text-xs font-mono text-rose-300 bg-rose-950/30">
              {runError}
            </div>
          )}

          {runOutput !== null && !running && (
            <pre className="px-4 py-3 text-xs font-mono text-emerald-300 whitespace-pre-wrap overflow-x-auto leading-relaxed">
              {runOutput}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
