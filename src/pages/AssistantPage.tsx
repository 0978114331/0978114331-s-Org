import { useEffect, useRef, useState } from 'react';
import {
  Send,
  Sparkles,
  Bot,
  User as UserIcon,
  Trash2,
  AlertCircle,
  RotateCcw,
  Square,
  Copy,
  Check,
  FileText,
  Image as ImageIcon,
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
  'Translate "Learning with AI makes studying faster" to Khmer',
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
  const abortRef = useRef<AbortController | null>(null);

  const isKm = lang === 'km';
  const suggestions = isKm ? SUGGESTIONS_KM : SUGGESTIONS_EN;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading, error]);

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
        const msg = err instanceof Error ? err.message : 'Unable to reach AI service.';
        setError(msg);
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
    <div className="pt-16 min-h-screen flex flex-col">
      <div className="section py-6 flex-1 flex flex-col w-full">
        {/* Clean Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="grid place-items-center w-11 h-11 rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 text-white shrink-0">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight">
                {isKm ? 'ជំនួយការឆាត AI' : 'AI Chat Assistant'}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {isKm
                  ? 'សួរសំណួរ សរសេរ និងសាកល្បងកូដ ឬបង្ហោះរូបភាព និងឯកសារ PDF'
                  : 'Structured answers · Syntax-highlighted code with live Run · Image & file upload'}
              </p>
            </div>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearConversation}
              className="btn-outline !py-2 !px-3.5 text-xs whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isKm ? 'សម្អាតការសន្ទនា' : 'New Chat'}</span>
            </button>
          )}
        </div>

        {/* Workspace Card */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`glass rounded-2xl shadow-soft flex-1 flex flex-col overflow-hidden transition-colors ${
            isDragging ? 'ring-2 ring-brand-500 bg-brand-50/40 dark:bg-brand-950/20' : ''
          }`}
          style={{ minHeight: '64vh' }}
        >
          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            {messages.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center py-8 px-2">
                <div className="grid place-items-center w-14 h-14 rounded-2xl bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-brand-600 dark:text-brand-400 mb-4">
                  <Bot className="w-7 h-7" />
                </div>
                <h2 className="font-bold text-xl text-slate-900 dark:text-white">
                  {isKm ? 'តើខ្ញុំអាចជួយអ្វីអ្នកបានថ្ងៃនេះ?' : 'How can I help you today?'}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-lg leading-relaxed">
                  {isKm
                    ? 'សួរជាភាសាខ្មែរ ឬអង់គ្លេស សរសេរកូដមានពណ៌ និងដំណើរការផ្ទាល់ ឬភ្ជាប់រូបភាព និងឯកសារ PDF ដើម្បីឱ្យ AI ជួយពន្យល់។'
                    : 'Ask in Khmer or English, generate colorful runnable code, or upload images, PDFs, and code files for instant analysis.'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-6 max-w-2xl w-full text-left">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 px-4 py-3 text-sm text-slate-700 dark:text-slate-200 hover:border-brand-500/50 hover:bg-brand-50/60 dark:hover:bg-brand-950/30 transition-colors text-left"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m, i) => {
              const isEmptyStreamingBubble =
                loading && i === messages.length - 1 && m.role === 'assistant' && !m.content;

              return (
                <div
                  key={i}
                  className={`flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}
                >
                  <div
                    className={`grid place-items-center w-8 h-8 rounded-lg shrink-0 mt-0.5 ${
                      m.role === 'user'
                        ? 'bg-brand-600 text-white'
                        : 'bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-brand-600 dark:text-brand-400'
                    }`}
                  >
                    {m.role === 'user' ? (
                      <UserIcon className="w-4 h-4" />
                    ) : (
                      <Bot className="w-4 h-4" />
                    )}
                  </div>

                  <div
                    className={`min-w-0 ${
                      m.role === 'user'
                        ? 'max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm bg-brand-600 text-white'
                        : 'flex-1 max-w-[92%] sm:max-w-[88%] rounded-2xl px-4 sm:px-5 py-4 border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/65'
                    }`}
                  >
                    {m.role === 'user' ? (
                      <div className="space-y-2.5">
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
                                    className="w-12 h-12 rounded-lg object-cover shrink-0"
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
                    ) : isEmptyStreamingBubble ? (
                      <div className="flex gap-1.5 py-1" aria-label="AI is typing">
                        <span
                          className="w-2 h-2 rounded-full bg-slate-400 animate-bounce"
                          style={{ animationDelay: '0ms' }}
                        />
                        <span
                          className="w-2 h-2 rounded-full bg-slate-400 animate-bounce"
                          style={{ animationDelay: '150ms' }}
                        />
                        <span
                          className="w-2 h-2 rounded-full bg-slate-400 animate-bounce"
                          style={{ animationDelay: '300ms' }}
                        />
                      </div>
                    ) : (
                      <div>
                        <FormattedMessage content={m.content} />
                        {!(loading && i === messages.length - 1) && (
                          <div className="flex items-center justify-end mt-3 pt-2 border-t border-slate-200/70 dark:border-slate-800/80">
                            <button
                              type="button"
                              onClick={() => handleCopyMessage(i, m.content)}
                              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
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
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {error && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-xl border border-rose-300/70 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
                {lastFailedTurn && !loading && (
                  <button
                    type="button"
                    onClick={retryLast}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 shrink-0 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {isKm ? 'ព្យាយាមម្តងទៀត' : 'Retry'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-slate-200 dark:border-slate-800 p-4 bg-white/40 dark:bg-slate-950/40">
            <AttachmentPreviewList
              attachments={attachments}
              onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
              isKm={isKm}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
              className="flex items-center gap-2"
            >
              <AttachmentTriggerButton
                disabled={loading}
                count={attachments.length}
                onFilesAdded={(items) => {
                  setError(null);
                  setAttachments((prev) => [...prev, ...items]);
                }}
                onError={(msg) => setError(msg)}
                isKm={isKm}
              />

              <label htmlFor="assistant-chat-input" className="sr-only">
                {isKm ? 'សាររបស់អ្នក' : 'Your message'}
              </label>
              <input
                id="assistant-chat-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  isKm
                    ? 'វាយសាររបស់អ្នក ឬទម្លាក់រូបភាព/ឯកសារនៅទីនេះ...'
                    : session
                      ? 'Ask a question, paste code, or attach an image/PDF...'
                      : 'Ask a question or attach an image/PDF...'
                }
                className="input flex-1"
              />

              {loading ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  aria-label={isKm ? 'បញ្ឈប់ការឆ្លើយ' : 'Stop generating'}
                  className="btn-outline !px-4 shrink-0"
                >
                  <Square className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() && attachments.length === 0}
                  aria-label={isKm ? 'ផ្ញើសារ' : 'Send message'}
                  className="btn-primary shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
