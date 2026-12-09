import { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Trash2,
  AlertCircle,
  RotateCcw,
  Square,
  Copy,
  Check,
  FileText,
  Image as ImageIcon,
  ArrowUp,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/context/LanguageContext';
import { streamAssistantChat, type AiChatMessage } from '@/lib/aiClient';
import {
  formatFileSize,
  MAX_ATTACHMENTS,
  readFileAsAttachment,
  type ChatAttachment,
} from '@/lib/fileAttachments';
import { formatFriendlyAiError } from '@/lib/toolPrompts';
import FormattedMessage from '@/components/FormattedMessage';
import { AttachmentPreviewList, AttachmentTriggerButton } from '@/components/AttachmentBar';

interface UiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
}

const SUGGESTIONS_EN = [
  'Build a responsive HTML profile card with CSS',
  'Explain photosynthesis with a clean summary',
  'Solve: 2x + 5 = 15 step by step',
  'Write a Python function to reverse a string',
];

const SUGGESTIONS_KM = [
  'សរសេរកូដ HTML និង CSS បង្កើតកាតប្រវត្តិរូបស្អាតមួយ',
  'ពន្យល់អំពីរស្មីសំយោគដោយសង្ខេប និងមានលំដាប់',
  'ដោះស្រាយសមីការ: 2x + 5 = 15 តាមជំហាន',
  'តើអ្នកអាចប្រាប់ខ្ញុំអំពីការរៀន មុខវិជ្ជា IT បានដែរឬទេ',
];

export default function AssistantPage() {
  const { session } = useAuth();
  const { lang } = useLang();
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedTurn, setLastFailedTurn] = useState<{
    prompt: string;
    attachments: ChatAttachment[];
  } | null>(null);
  const [copiedMsgIdx, setCopiedMsgIdx] = useState<number | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isKm = lang === 'km';
  const suggestions = isKm ? SUGGESTIONS_KM : SUGGESTIONS_EN;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading, error]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  async function send(
    text: string,
    overrideAttachments?: ChatAttachment[],
    baseMessages?: UiChatMessage[]
  ) {
    const content = text.trim();
    const attached = overrideAttachments ?? attachments;
    if ((!content && attached.length === 0) || loading) return;

    const prior = baseMessages ?? messages;
    const userMessage: UiChatMessage = {
      role: 'user',
      content,
      attachments: attached.length > 0 ? attached : undefined,
    };
    const nextHistory: UiChatMessage[] = [...prior, userMessage];

    setError(null);
    setLastFailedTurn(null);
    setMessages([...nextHistory, { role: 'assistant', content: '' }]);
    if (!baseMessages) {
      setInput('');
      setAttachments([]);
    }
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let receivedAnyText = false;

    const apiPayload: AiChatMessage[] = nextHistory.map((m) => ({
      role: m.role,
      content: m.content,
      attachments: m.attachments?.map(({ name, mimeType, kind, data }) => ({
        name,
        mimeType,
        kind,
        data,
      })),
    }));

    try {
      await streamAssistantChat({
        messages: apiPayload,
        lang,
        signal: controller.signal,
        onChunk: (chunk) => {
          receivedAnyText = true;
          setMessages((prev) => {
            const updated = [...prev];
            const lastIdx = updated.length - 1;
            if (lastIdx >= 0 && updated[lastIdx].role === 'assistant') {
              updated[lastIdx] = {
                ...updated[lastIdx],
                content: updated[lastIdx].content + chunk,
              };
            }
            return updated;
          });
        },
      });

      if (!receivedAnyText) {
        setMessages(nextHistory);
        setError(
          isKm
            ? 'មិនមានចម្លើយពី AI ទេ។ សូមព្យាយាមម្តងទៀត។'
            : 'The AI returned an empty response. Please try again.'
        );
        setLastFailedTurn({ prompt: content, attachments: attached });
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        if (!receivedAnyText) {
          setMessages(nextHistory);
        }
      } else {
        if (!receivedAnyText) {
          setMessages(nextHistory);
        }
        const raw = err instanceof Error ? err.message : 'Unable to reach AI service.';
        setError(formatFriendlyAiError(raw, isKm));
        setLastFailedTurn({ prompt: content, attachments: attached });
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  }

  function stopStreaming() {
    abortRef.current?.abort();
  }

  function retryLast() {
    if (!lastFailedTurn || loading) return;
    const lastMsg = messages[messages.length - 1];
    const base =
      lastMsg && lastMsg.role === 'user' && lastMsg.content === lastFailedTurn.prompt
        ? messages.slice(0, -1)
        : messages;
    send(lastFailedTurn.prompt, lastFailedTurn.attachments, base);
  }

  function clearConversation() {
    abortRef.current?.abort();
    setMessages([]);
    setAttachments([]);
    setError(null);
    setLastFailedTurn(null);
  }

  async function handleCopyMessage(idx: number, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgIdx(idx);
      setTimeout(() => setCopiedMsgIdx(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;

    const remaining = MAX_ATTACHMENTS - attachments.length;
    if (remaining <= 0) {
      setError(
        isKm
          ? `អាចភ្ជាប់ឯកសារបានច្រើនបំផុត ${MAX_ATTACHMENTS} ឯកសារប៉ុណ្ណោះ។`
          : `You can attach up to ${MAX_ATTACHMENTS} files at once.`
      );
      return;
    }

    const loaded: ChatAttachment[] = [];
    for (const file of files.slice(0, remaining)) {
      try {
        loaded.push(await readFileAsAttachment(file));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to attach file.');
      }
    }
    if (loaded.length > 0) {
      setAttachments((prev) => [...prev, ...loaded]);
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`mt-16 flex flex-col h-[calc(100dvh-4rem)] overflow-hidden transition-colors ${
        isDragging ? 'bg-brand-50/40 dark:bg-brand-950/20' : ''
      }`}
    >
      {/* Slim Header Bar */}
      <div className="shrink-0 border-b border-slate-200/70 dark:border-slate-800/80 bg-white/60 dark:bg-slate-950/60 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="grid place-items-center w-8 h-8 rounded-lg bg-gradient-to-br from-brand-500 to-accent-500 text-white shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {isKm ? 'ជំនួយការឆាត AI' : 'AI Chat Assistant'}
              </h1>
            </div>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearConversation}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isKm ? 'សន្ទនាថ្មី' : 'New Chat'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Centered Gemini-Style Conversation Stream */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 py-5 sm:py-10 space-y-7">
          {messages.length === 0 && (
            <div className="py-2 sm:py-10">
              <div className="flex flex-col items-center text-center mb-5 sm:mb-8">
                <div className="grid place-items-center w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-brand-500 to-accent-500 text-white shadow-soft mb-3 sm:mb-4">
                  <Sparkles className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <h2 className="text-xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {isKm ? 'តើខ្ញុំអាចជួយអ្វីអ្នកបានថ្ងៃនេះ?' : 'How can I help you today?'}
                </h2>
                <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400 mt-1.5 sm:mt-2 max-w-xl leading-relaxed">
                  {isKm
                    ? 'សួរជាភាសាខ្មែរ ឬអង់គ្លេស សរសេរកូដមានពណ៌ និងដំណើរការផ្ទាល់ ឬភ្ជាប់រូបភាព និងឯកសារ PDF។'
                    : 'Ask in Khmer or English, generate colorful runnable code, or upload images, PDFs, and code files.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="group text-left rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white/80 dark:bg-slate-900/50 p-4 text-sm text-slate-700 dark:text-slate-200 hover:border-brand-500/50 hover:bg-brand-50/40 dark:hover:bg-brand-950/25 transition-all"
                  >
                    <div className="flex items-start gap-2.5">
                      <Sparkles className="w-4 h-4 text-brand-500 shrink-0 mt-0.5 opacity-80 group-hover:opacity-100" />
                      <span className="leading-relaxed">{s}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) => {
            const isEmptyStreamingBubble =
              loading && i === messages.length - 1 && m.role === 'assistant' && !m.content;

            if (m.role === 'user') {
              return (
                <div key={i} className="flex justify-end">
                  <div className="max-w-[85%] sm:max-w-[76%] rounded-2xl rounded-tr-sm px-4 py-3 text-sm bg-brand-600 text-white shadow-soft space-y-2.5">
                    {m.attachments && m.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {m.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="flex items-center gap-2 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs text-white"
                          >
                            {att.kind === 'image' && att.previewUrl ? (
                              <img
                                src={att.previewUrl}
                                alt={att.name}
                                className="w-11 h-11 rounded-lg object-cover shrink-0"
                              />
                            ) : att.kind === 'image' ? (
                              <ImageIcon className="w-4 h-4 shrink-0" />
                            ) : (
                              <FileText className="w-4 h-4 shrink-0" />
                            )}
                            <div className="min-w-0 max-w-[160px]">
                              <div className="truncate font-medium">{att.name}</div>
                              <div className="text-[11px] text-white/80 tabular-nums">
                                {formatFileSize(att.size)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {m.content && (
                      <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div key={i} className="flex items-start gap-3.5">
                <div className="grid place-items-center w-8 h-8 rounded-full bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-brand-600 dark:text-brand-400 shrink-0 mt-0.5">
                  <Sparkles className="w-4 h-4" />
                </div>

                <div className="flex-1 min-w-0">
                  {isEmptyStreamingBubble ? (
                    <div className="flex gap-1.5 py-2.5" aria-label="AI is typing">
                      <span className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  ) : (
                    <>
                      <FormattedMessage content={m.content} />
                      {!(loading && i === messages.length - 1) && (
                        <div className="flex items-center gap-2 mt-2.5">
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(i, m.content)}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
                            aria-label={isKm ? 'ចម្លងចម្លើយ' : 'Copy reply'}
                          >
                            {copiedMsgIdx === i ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  {isKm ? 'បានចម្លង' : 'Copied'}
                                </span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{isKm ? 'ចម្លងចម្លើយ' : 'Copy'}</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {error && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-rose-300/70 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span className="leading-relaxed">{error}</span>
              </div>
              {lastFailedTurn && !loading && (
                <button
                  type="button"
                  onClick={retryLast}
                  className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 shrink-0 whitespace-nowrap self-end sm:self-center"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {isKm ? 'ព្យាយាមម្តងទៀត' : 'Retry'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Floating Gemini-Style Bottom Composer */}
      <div className="shrink-0 bg-slate-50/95 dark:bg-slate-950/95 pt-2 pb-3 sm:pb-4 px-4">
        <div className="max-w-3xl mx-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-glass px-3.5 pt-3 pb-2.5 transition-shadow focus-within:ring-2 focus-within:ring-brand-500/40"
          >
            <AttachmentPreviewList
              attachments={attachments}
              onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
              isKm={isKm}
            />

            <label htmlFor="assistant-chat-input" className="sr-only">
              {isKm ? 'សាររបស់អ្នក' : 'Your message'}
            </label>
            <textarea
              ref={textareaRef}
              id="assistant-chat-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={
                isKm
                  ? 'សួរ ឬភ្ជាប់រូបភាព/ឯកសារនៅទីនេះ...'
                  : session
                    ? 'Ask anything, or drop an image / PDF...'
                    : 'Ask a question or attach an image / PDF...'
              }
              className="w-full resize-none bg-transparent px-1.5 py-1 text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none min-h-[2.25rem] max-h-40 leading-relaxed"
            />

            <div className="flex items-center justify-between gap-2 pt-1.5 mt-1 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex items-center gap-1.5">
                <AttachmentTriggerButton
                  variant="composer"
                  disabled={loading}
                  count={attachments.length}
                  onFilesAdded={(items) => {
                    setError(null);
                    setAttachments((prev) => [...prev, ...items]);
                  }}
                  onError={(msg) => setError(msg)}
                  isKm={isKm}
                />
                <span className="text-xs text-slate-400 hidden sm:inline">
                  {isKm ? 'Enter ផ្ញើ · Shift+Enter ចុះបន្ទាត់' : 'Enter to send · Shift+Enter for new line'}
                </span>
              </div>

              {loading ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  aria-label={isKm ? 'បញ្ឈប់ការឆ្លើយ' : 'Stop generating'}
                  className="grid place-items-center w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() && attachments.length === 0}
                  aria-label={isKm ? 'ផ្ញើសារ' : 'Send message'}
                  className="grid place-items-center w-9 h-9 rounded-full bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-sm shrink-0"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
