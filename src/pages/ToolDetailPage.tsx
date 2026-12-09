import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Star,
  Heart,
  Lock,
  Zap,
  CheckCircle2,
  Sparkles,
  Send,
  ShoppingCart,
  AlertCircle,
  Copy,
  Check,
} from 'lucide-react';
import type { AITool, Purchase } from '@/lib/supabase';
import { supabase } from '@/lib/supabase';
import { getToolIcon } from '@/data/catalog';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/context/LanguageContext';
import { runAiTool } from '@/lib/aiClient';
import type { ChatAttachment } from '@/lib/fileAttachments';
import FormattedMessage from '@/components/FormattedMessage';
import { AttachmentPreviewList, AttachmentTriggerButton } from '@/components/AttachmentBar';
import PaymentModal from '@/components/PaymentModal';

export default function ToolDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { session, profile } = useAuth();
  const { t, lang } = useLang();
  const isKm = lang === 'km';
  const [tool, setTool] = useState<AITool | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFavorite, setIsFavorite] = useState(false);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [output, setOutput] = useState('');
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [usageToday, setUsageToday] = useState(0);
  const [hasPurchased, setHasPurchased] = useState(false);
  const [showPayment, setShowPayment] = useState(false);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setOutput('');
    setError(null);
    setAttachments([]);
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

  async function runTool() {
    if (!tool || (!input.trim() && attachments.length === 0) || running) return;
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
    setRunning(true);
    setOutput('');
    setError(null);

    try {
      const result = await runAiTool({
        slug: tool.slug,
        name: tool.name,
        description: tool.description,
        input,
        attachments: attachments.map(({ name, mimeType, kind, data }) => ({
          name,
          mimeType,
          kind,
          data,
        })),
        lang,
      });

      await supabase
        .from('usage_logs')
        .insert({ tool_id: tool.id, user_id: session.user.id });
      setUsageToday((u) => u + 1);
      setOutput(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate AI output. Please try again.');
    } finally {
      setRunning(false);
    }
  }

  async function copyOutput() {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopiedOutput(true);
      setTimeout(() => setCopiedOutput(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  if (loading) {
    return (
      <div className="pt-16 section py-20">
        <div className="card p-8 h-96 animate-pulse" />
      </div>
    );
  }

  if (!tool) {
    return (
      <div className="pt-16 section py-20 text-center">
        <p className="text-slate-500">Tool not found.</p>
        <Link to="/tools" className="btn-primary mt-4">Back to Tools</Link>
      </div>
    );
  }

  const Icon = getToolIcon(tool.icon);
  const isPro = profile?.plan === 'pro';
  const limit = isPro ? Infinity : tool.usage_limit_free;
  const remaining = Math.max(0, limit - usageToday);

  return (
    <div className="pt-16 min-h-screen">
      <div className="section py-10">
        <Link to="/tools" className="btn-ghost !pl-0 mb-6">
          <ArrowLeft className="w-4 h-4" /> {t('tool.backToTools')}
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left: info */}
          <div className="lg:col-span-1">
            <div className="glass rounded-2xl shadow-soft p-6 sticky top-24">
              <div className="flex items-start justify-between">
                <div className="grid place-items-center w-14 h-14 rounded-2xl bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-brand-600 dark:text-brand-400">
                  <Icon className="w-7 h-7" />
                </div>
                {session && (
                  <button onClick={toggleFavorite} className="btn-ghost !p-2" aria-label="Favorite">
                    <Heart className={`w-5 h-5 ${isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                  </button>
                )}
              </div>
              <h1 className="text-2xl font-extrabold mt-4">{tool.name}</h1>
              <div className="flex flex-wrap items-center gap-2 mt-2 text-sm">
                <div className="flex items-center gap-1">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                  <span className="font-medium tabular-nums">{Number(tool.rating).toFixed(1)}</span>
                  <span className="text-slate-400 tabular-nums">({tool.reviews_count})</span>
                </div>
                <span className="text-slate-400">·</span>
                <span className="text-slate-500 dark:text-slate-400">{tool.category}</span>
                <span className="text-slate-400">·</span>
                <span className={tool.is_pro ? 'text-brand-600 dark:text-brand-400 font-medium' : 'text-accent-600 dark:text-accent-400 font-medium'}>
                  {tool.is_pro ? 'Pro' : 'Free'}
                </span>
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-4 leading-relaxed">{tool.description}</p>

              <div className="mt-6 space-y-3 text-sm">
                <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200/70 dark:border-slate-800">
                  <span className="flex items-center gap-2"><Zap className="w-4 h-4 text-brand-500" /> {t('tool.dailyLimit')}</span>
                  <span className="font-semibold tabular-nums">{isPro ? t('tool.unlimited') : `${tool.usage_limit_free}/day`}</span>
                </div>
                {session && (
                  <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200/70 dark:border-slate-800">
                    <span className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-accent-500" /> {t('tool.usedToday')}</span>
                    <span className="font-semibold tabular-nums">{usageToday}</span>
                  </div>
                )}
                {session && !isPro && (
                  <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-sm">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-brand-700 dark:text-brand-300">{t('tool.remainingToday')}</span>
                      <span className="font-semibold text-brand-700 dark:text-brand-300 tabular-nums">{remaining}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-brand-200 dark:bg-brand-900 overflow-hidden">
                      <div className="h-full bg-brand-600 transition-all" style={{ width: `${(remaining / tool.usage_limit_free) * 100}%` }} />
                    </div>
                  </div>
                )}
              </div>

              {!session && (
                <Link to="/signup" className="btn-primary w-full mt-4">
                  {t('tool.signUpToUse')}
                </Link>
              )}
              {session && !isPro && tool.is_pro && !hasPurchased && Number(tool.price) > 0 && (
                <button onClick={() => setShowPayment(true)} className="btn-accent w-full mt-4">
                  <ShoppingCart className="w-4 h-4" /> {t('tool.buyNow')} ${Number(tool.price).toFixed(2)}
                </button>
              )}
              {session && !isPro && tool.is_pro && hasPurchased && (
                <div className="mt-4 flex items-center justify-center gap-2 py-2 text-sm font-semibold text-brand-600 dark:text-brand-400">
                  <CheckCircle2 className="w-4 h-4" /> {t('tool.purchased')}
                </div>
              )}
              {session && !isPro && tool.is_pro && Number(tool.price) === 0 && !hasPurchased && (
                <Link to="/pricing" className="btn-primary w-full mt-4">
                  <Lock className="w-4 h-4" /> {t('tool.upgradeToPro')}
                </Link>
              )}
            </div>
          </div>

          {/* Right: interactive */}
          <div className="lg:col-span-2 space-y-6">
            <div className="glass rounded-2xl shadow-soft p-6">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-brand-500" />
                {t('tool.try')} {tool.name}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {isKm
                  ? 'បញ្ចូលសំណើរបស់អ្នក ឬភ្ជាប់រូបភាព/ឯកសារ PDF/កូដខាងក្រោម រួចចុចដំណើរការ។'
                  : 'Enter your prompt or attach an image, PDF, or code file below and run the tool.'}
              </p>

              <div className="mt-4">
                <AttachmentPreviewList
                  attachments={attachments}
                  onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                  isKm={isKm}
                />

                <label htmlFor="tool-prompt-input" className="sr-only">
                  {tool.name} input
                </label>
                <textarea
                  id="tool-prompt-input"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  rows={5}
                  placeholder={isKm ? 'វាយសំណើរបស់អ្នកនៅទីនេះ...' : 'Type your input here...'}
                  className="input resize-y"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
                <div className="flex items-center gap-2">
                  <AttachmentTriggerButton
                    disabled={running}
                    count={attachments.length}
                    onFilesAdded={(items) => {
                      setError(null);
                      setAttachments((prev) => [...prev, ...items]);
                    }}
                    onError={(msg) => setError(msg)}
                    isKm={isKm}
                  />
                  <span className="text-xs text-slate-400">
                    {session ? `${remaining} uses remaining today` : 'Sign in to use'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={runTool}
                  disabled={running || (!input.trim() && attachments.length === 0)}
                  className="btn-primary whitespace-nowrap shrink-0"
                >
                  {running ? (
                    <span className="flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      {t('tool.running')}
                    </span>
                  ) : (
                    <>
                      <Send className="w-4 h-4" /> {t('tool.run')}
                    </>
                  )}
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-6 flex items-start gap-2.5 rounded-xl border border-rose-300/70 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {output && (
                <div className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800 animate-fade-in">
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      <CheckCircle2 className="w-4 h-4 text-accent-500" />
                      <span>{t('tool.result')}</span>
                    </div>
                    <button
                      type="button"
                      onClick={copyOutput}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      {copiedOutput ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {isKm ? 'បានចម្លង' : 'Copied'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{isKm ? 'ចម្លងលទ្ធផល' : 'Copy Result'}</span>
                        </>
                      )}
                    </button>
                  </div>
                  <FormattedMessage content={output} />
                </div>
              )}
            </div>

            {/* Reviews */}
            <div className="glass rounded-2xl shadow-soft p-6">
              <h3 className="font-semibold mb-3">{t('tool.reviews')}</h3>
              <div className="space-y-3">
                {[
                  { name: 'Sopheap L.', rating: 5, text: 'This tool saved me hours of work!' },
                  { name: 'Dara K.', rating: 4, text: 'Very helpful, would recommend to other students.' },
                ].map((r, i) => (
                  <div key={i} className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm">{r.name}</span>
                      <div className="flex">
                        {Array.from({ length: 5 }).map((_, j) => (
                          <Star key={j} className={`w-3 h-3 ${j < r.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                        ))}
                      </div>
                    </div>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{r.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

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
