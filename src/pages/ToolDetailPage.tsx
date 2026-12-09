import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  FileText,
  Heart,
  Image as ImageIcon,
  Info,
  Lock,
  RotateCcw,
  ShoppingCart,
  Sparkles,
  Square,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { AITool, Purchase } from '@/lib/supabase';
import { supabase } from '@/lib/supabase';
import { getToolIcon } from '@/data/catalog';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/context/LanguageContext';
import { streamAssistantChat, type AiChatMessage } from '@/lib/aiClient';
import {
  formatFileSize,
  MAX_ATTACHMENTS,
  readFileAsAttachment,
  type ChatAttachment,
} from '@/lib/fileAttachments';
import { formatFriendlyAiError, getToolStarterPrompts } from '@/lib/toolPrompts';
import FormattedMessage from '@/components/FormattedMessage';
import { AttachmentPreviewList, AttachmentTriggerButton } from '@/components/AttachmentBar';
import PaymentModal from '@/components/PaymentModal';

interface ToolChatMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
}

export default function ToolDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { session, profile } = useAuth();
  const { t, lang } = useLang();
  const isKm = lang === 'km';

  const [tool, setTool] = useState<AITool | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFavorite, setIsFavorite] = useState(false);
  const [usageToday, setUsageToday] = useState(0);
  const [hasPurchased, setHasPurchased] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const [messages, setMessages] = useState<ToolChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedTurn, setLastFailedTurn] = useState<{
    prompt: string;
    attachments: ChatAttachment[];
  } | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!slug) return;
    abortRef.current?.abort();
    setLoading(true);
    setMessages([]);
    setInput('');
    setAttachments([]);
    setError(null);
    setLastFailedTurn(null);
    setShowInfo(false);

    supabase
      .from('ai_tools')
      .select('*')
      .eq('slug', slug)
      .maybeSingle()
      .then(({ data }) => {
        setTool(data as AITool | null);
        setLoading(false);
      });
  }, [slug]);

  useEffect(() => {
    if (!session?.user || !tool) return;
    supabase
      .from('favorites')
      .select('id')
      .eq('user_id', session.user.id)
      .eq('tool_id', tool.id)
      .maybeSingle()
      .then(({ data }) => setIsFavorite(!!data));

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    supabase
      .from('usage_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', session.user.id)
      .eq('tool_id', tool.id)
      .gte('created_at', start.toISOString())
      .then(({ count }) => setUsageToday(count ?? 0));

    supabase
      .from('purchases')
      .select('id')
      .eq('user_id', session.user.id)
      .eq('item_type', 'tool')
      .eq('item_id', tool.id)
      .eq('status', 'completed')
      .maybeSingle()
      .then(({ data }) => setHasPurchased(!!(data as Purchase | null)));
  }, [session, tool]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, running, error]);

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

  async function toggleFavorite() {
    if (!session?.user || !tool) return;
    if (isFavorite) {
      setIsFavorite(false);
      await supabase.from('favorites').delete().eq('tool_id', tool.id).eq('user_id', session.user.id);
    } else {
      setIsFavorite(true);
      await supabase.from('favorites').insert({ tool_id: tool.id, user_id: session.user.id });
    }
  }

  async function sendPrompt(
    promptText: string,
    overrideAttachments?: ChatAttachment[],
    baseMessages?: ToolChatMessage[]
  ) {
    if (!tool || running) return;
    const content = promptText.trim();
    const attached = overrideAttachments ?? attachments;
    if (!content && attached.length === 0) return;

    if (!session?.user) {
      navigate('/login');
      return;
    }

    const isPro = profile?.plan === 'pro';
    if (!isPro && usageToday >= tool.usage_limit_free) {
      setError(
        isKm
          ? 'អ្នកបានប្រើប្រាស់អស់ដែនកំណត់ប្រចាំថ្ងៃហើយ។ សូមអាប់គ្រេតទៅ Pro ដើម្បីប្រើមិនកំណត់។'
          : 'You have reached your daily free limit for this tool. Upgrade to Pro for unlimited usage.'
      );
      return;
    }

    const prior = baseMessages ?? messages;
    const userMessage: ToolChatMessage = {
      role: 'user',
      content,
      attachments: attached.length > 0 ? attached : undefined,
    };
    const nextHistory: ToolChatMessage[] = [...prior, userMessage];

    setError(null);
    setLastFailedTurn(null);
    setMessages([...nextHistory, { role: 'assistant', content: '' }]);
    if (!baseMessages) {
      setInput('');
      setAttachments([]);
    }
    setRunning(true);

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
        toolContext: {
          slug: tool.slug,
          name: tool.name,
          description: tool.description,
        },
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
      } else {
        await supabase
          .from('usage_logs')
          .insert({ tool_id: tool.id, user_id: session.user.id });
        setUsageToday((u) => u + 1);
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
      setRunning(false);
    }
  }

  function stopStreaming() {
    abortRef.current?.abort();
  }

  function retryLast() {
    if (!lastFailedTurn || running) return;
    const lastMsg = messages[messages.length - 1];
    const base =
      lastMsg && lastMsg.role === 'user' && lastMsg.content === lastFailedTurn.prompt
        ? messages.slice(0, -1)
        : messages;
    sendPrompt(lastFailedTurn.prompt, lastFailedTurn.attachments, base);
  }

  function clearConversation() {
    abortRef.current?.abort();
    setMessages([]);
    setAttachments([]);
    setError(null);
    setLastFailedTurn(null);
  }

  async function copyMessage(idx: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;

    const remainingSlots = MAX_ATTACHMENTS - attachments.length;
    if (remainingSlots <= 0) {
      setError(
        isKm
          ? `អាចភ្ជាប់ឯកសារបានច្រើនបំផុត ${MAX_ATTACHMENTS} ឯកសារប៉ុណ្ណោះ។`
          : `You can attach up to ${MAX_ATTACHMENTS} files at once.`
      );
      return;
    }

    const loaded: ChatAttachment[] = [];
    for (const file of files.slice(0, remainingSlots)) {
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

  if (loading) {
    return (
      <div className="pt-20 max-w-3xl mx-auto px-4 w-full">
        <div className="h-10 w-48 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse mb-8" />
        <div className="h-64 rounded-3xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (!tool) {
    return (
      <div className="pt-24 max-w-xl mx-auto px-4 text-center">
        <p className="text-slate-500">{isKm ? 'រកមិនឃើញឧបករណ៍នេះទេ។' : 'Tool not found.'}</p>
        <Link to="/tools" className="btn-primary mt-4">
          {t('tool.backToTools')}
        </Link>
      </div>
    );
  }

  const Icon = getToolIcon(tool.icon);
  const isPro = profile?.plan === 'pro';
  const limit = isPro ? Infinity : tool.usage_limit_free;
  const remaining = Math.max(0, limit - usageToday);
  const starterPrompts = getToolStarterPrompts(tool.slug, isKm);
  const limitReached = Boolean(session && !isPro && remaining === 0);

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
      {/* Slim Gemini-style Workspace Header */}
      <div className="shrink-0 border-b border-slate-200/70 dark:border-slate-800/80 bg-white/60 dark:bg-slate-950/60 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              to="/tools"
              className="grid place-items-center w-8 h-8 rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              aria-label={t('tool.backToTools')}
              title={t('tool.backToTools')}
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>

            <div className="grid place-items-center w-8 h-8 rounded-lg bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-brand-600 dark:text-brand-400 shrink-0">
              <Icon className="w-4 h-4" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {tool.name}
                </h1>
                <span className="hidden sm:inline text-xs text-slate-400 tabular-nums whitespace-nowrap">
                  ★ {Number(tool.rating).toFixed(1)} · {tool.category} ·{' '}
                  <span className={tool.is_pro ? 'text-brand-600 dark:text-brand-400 font-medium' : 'text-emerald-600 dark:text-emerald-400 font-medium'}>
                    {tool.is_pro ? 'Pro' : 'Free'}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {session && (
              <span className="hidden sm:inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-900 tabular-nums">
                <Zap className="w-3.5 h-3.5 text-brand-500" />
                {isPro
                  ? isKm
                    ? 'មិនកំណត់'
                    : 'Unlimited'
                  : isKm
                    ? `នៅសល់ ${remaining}/${tool.usage_limit_free}`
                    : `${remaining}/${tool.usage_limit_free} left`}
              </span>
            )}

            {messages.length > 0 && (
              <button
                type="button"
                onClick={clearConversation}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isKm ? 'ចាប់ផ្តើមថ្មី' : 'New Chat'}</span>
              </button>
            )}

            {session && (
              <button
                type="button"
                onClick={toggleFavorite}
                className="grid place-items-center w-8 h-8 rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Favorite"
              >
                <Heart className={`w-4 h-4 ${isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowInfo(true)}
              className="grid place-items-center w-8 h-8 rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label={isKm ? 'ព័ត៌មានឧបករណ៍ និងមតិ' : 'Tool details and reviews'}
              title={isKm ? 'ព័ត៌មានឧបករណ៍ និងមតិ' : 'Tool details & reviews'}
            >
              <Info className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Centered Gemini-Style Conversation Stream */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 py-5 sm:py-10 space-y-7">
          {messages.length === 0 && (
            <div className="py-2 sm:py-10">
              <div className="flex flex-col items-center text-center mb-5 sm:mb-8">
                <div className="grid place-items-center w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-brand-500 to-accent-500 text-white shadow-soft mb-3 sm:mb-4">
                  <Icon className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <h2 className="text-xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {tool.name}
                </h2>
                <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400 mt-1.5 sm:mt-2 max-w-xl leading-relaxed">
                  {tool.description}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendPrompt(prompt)}
                    className="group text-left rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white/80 dark:bg-slate-900/50 p-4 text-sm text-slate-700 dark:text-slate-200 hover:border-brand-500/50 hover:bg-brand-50/40 dark:hover:bg-brand-950/25 transition-all"
                  >
                    <div className="flex items-start gap-2.5">
                      <Sparkles className="w-4 h-4 text-brand-500 shrink-0 mt-0.5 opacity-80 group-hover:opacity-100" />
                      <span className="leading-relaxed">{prompt}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) => {
            const isEmptyStreaming =
              running && i === messages.length - 1 && m.role === 'assistant' && !m.content;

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
                  {isEmptyStreaming ? (
                    <div className="flex gap-1.5 py-2.5" aria-label="AI is generating">
                      <span className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  ) : (
                    <>
                      <FormattedMessage content={m.content} />
                      {!(running && i === messages.length - 1) && (
                        <div className="flex items-center gap-2 mt-2.5">
                          <button
                            type="button"
                            onClick={() => copyMessage(i, m.content)}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
                          >
                            {copiedIdx === i ? (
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
              {lastFailedTurn && !running && (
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
          {!session && (
            <div className="mb-2.5 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-slate-600 dark:text-slate-300">
                {isKm
                  ? 'សូមចូលគណនីដើម្បីប្រើប្រាស់ និងរក្សាទុកចំនួនដងប្រចាំថ្ងៃរបស់អ្នក។'
                  : 'Sign in to run this AI tool and track your daily usage.'}
              </span>
              <Link to="/login" className="btn-primary !py-1.5 !px-3.5 text-xs whitespace-nowrap shrink-0">
                {t('nav.signin')}
              </Link>
            </div>
          )}

          {limitReached && (
            <div className="mb-2.5 flex items-center justify-between gap-3 rounded-2xl border border-brand-200 dark:border-brand-800/60 bg-brand-50/90 dark:bg-brand-950/40 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-brand-800 dark:text-brand-200">
                {isKm
                  ? 'អ្នកបានប្រើអស់ដែនកំណត់ថ្ងៃនេះហើយ។ អាប់គ្រេតទៅ Pro ដើម្បីប្រើមិនកំណត់!'
                  : 'Daily free limit reached. Upgrade to Pro for unlimited runs.'}
              </span>
              {tool.is_pro && Number(tool.price) > 0 && !hasPurchased ? (
                <button
                  type="button"
                  onClick={() => setShowPayment(true)}
                  className="btn-accent !py-1.5 !px-3.5 text-xs whitespace-nowrap shrink-0"
                >
                  <ShoppingCart className="w-3.5 h-3.5" /> ${Number(tool.price).toFixed(2)}
                </button>
              ) : (
                <Link to="/pricing" className="btn-primary !py-1.5 !px-3.5 text-xs whitespace-nowrap shrink-0">
                  <Lock className="w-3.5 h-3.5" /> {t('tool.upgradeToPro')}
                </Link>
              )}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-glass px-3.5 pt-3 pb-2.5 transition-shadow focus-within:ring-2 focus-within:ring-brand-500/40"
          >
            <AttachmentPreviewList
              attachments={attachments}
              onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
              isKm={isKm}
            />

            <label htmlFor="tool-prompt-input" className="sr-only">
              {tool.name} input
            </label>
            <textarea
              ref={textareaRef}
              id="tool-prompt-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendPrompt(input);
                }
              }}
              placeholder={
                isKm
                  ? 'សួរ ឬភ្ជាប់រូបភាព/ឯកសារនៅទីនេះ...'
                  : 'Ask anything, or drop an image / PDF...'
              }
              className="w-full resize-none bg-transparent px-1.5 py-1 text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none min-h-[2.25rem] max-h-40 leading-relaxed"
            />

            <div className="flex items-center justify-between gap-2 pt-1.5 mt-1 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex items-center gap-1.5">
                <AttachmentTriggerButton
                  variant="composer"
                  disabled={running}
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

              <div className="flex items-center gap-2">
                {session && !isPro && (
                  <span className="text-xs text-slate-400 sm:hidden tabular-nums">
                    {remaining}/{tool.usage_limit_free}
                  </span>
                )}
                {running ? (
                  <button
                    type="button"
                    onClick={stopStreaming}
                    aria-label={isKm ? 'បញ្ឈប់' : 'Stop generating'}
                    className="grid place-items-center w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() && attachments.length === 0}
                    aria-label={isKm ? 'ផ្ញើ' : 'Send prompt'}
                    className="grid place-items-center w-9 h-9 rounded-full bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-sm"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Clean Slide-Over Modal for Tool Details, Usage & Reviews */}
      {showInfo && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowInfo(false)}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="grid place-items-center w-12 h-12 rounded-2xl bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-brand-600 dark:text-brand-400">
                  <Icon className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">{tool.name}</h3>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      {Number(tool.rating).toFixed(1)} ({tool.reviews_count})
                    </span>
                    <span>·</span>
                    <span>{tool.category}</span>
                    <span>·</span>
                    <span>{tool.is_pro ? 'Pro' : 'Free'}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                className="grid place-items-center w-8 h-8 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 mt-4 leading-relaxed">
              {tool.description}
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-xs text-slate-500 dark:text-slate-400">{t('tool.dailyLimit')}</div>
                <div className="font-semibold mt-0.5 tabular-nums">
                  {isPro ? t('tool.unlimited') : `${tool.usage_limit_free}/day`}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-xs text-slate-500 dark:text-slate-400">{t('tool.remainingToday')}</div>
                <div className="font-semibold mt-0.5 tabular-nums">
                  {isPro ? t('tool.unlimited') : remaining}
                </div>
              </div>
            </div>

            {session && !isPro && tool.is_pro && !hasPurchased && Number(tool.price) > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowInfo(false);
                  setShowPayment(true);
                }}
                className="btn-accent w-full mt-4"
              >
                <ShoppingCart className="w-4 h-4" /> {t('tool.buyNow')} ${Number(tool.price).toFixed(2)}
              </button>
            )}

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
              <h4 className="text-sm font-semibold mb-3">{t('tool.reviews')}</h4>
              <div className="space-y-2.5">
                {[
                  { name: 'Sopheap L.', rating: 5, text: 'This tool saved me hours of work!' },
                  { name: 'Dara K.', rating: 4, text: 'Very helpful, would recommend to other students.' },
                ].map((r, i) => (
                  <div key={i} className="p-3 rounded-xl border border-slate-200/70 dark:border-slate-800 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{r.name}</span>
                      <div className="flex">
                        {Array.from({ length: 5 }).map((_, j) => (
                          <Star
                            key={j}
                            className={`w-3 h-3 ${j < r.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`}
                          />
                        ))}
                      </div>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 mt-1 text-xs">{r.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {showPayment && tool && (
        <PaymentModal
          open={showPayment}
          onClose={() => setShowPayment(false)}
          itemType="tool"
          itemId={tool.id}
          itemName={tool.name}
          amount={Number(tool.price)}
          onSuccess={() => setHasPurchased(true)}
        />
      )}
    </div>
  );
}
