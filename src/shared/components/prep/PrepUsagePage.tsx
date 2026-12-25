// src/shared/components/prep/PrepUsagePage.tsx
//
// Scoped prep-usage roll-up, shared by the faculty portal (own usage) and the
// admin portal (department / college roll-up). The server decides the scope
// from the caller's role and college — the page never asks, it only renders.
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, GraduationCap, CheckCircle2, HelpCircle, Activity, AlertTriangle } from 'lucide-react';
import { fetchPrepUsage, type PrepUsageRollup } from '@/shared/services/prepContentService';

const scopeChipLabels: Record<PrepUsageRollup['scope'], string> = {
  own: 'Own usage',
  department: 'Department',
  college: 'College-wide',
};

const scopeChipClasses: Record<PrepUsageRollup['scope'], string> = {
  own: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  department: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300 border-teal-200 dark:border-teal-800',
  college: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300 border-violet-200 dark:border-violet-800',
};

function formatLastVisited(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function StatCard({
  label,
  value,
  suffix,
  hint,
  icon,
  tone = 'slate',
}: {
  label: string;
  value: string;
  suffix?: string;
  hint?: string;
  icon: React.ReactNode;
  tone?: 'slate' | 'teal' | 'amber' | 'emerald' | 'violet';
}) {
  const tones: Record<string, string> = {
    slate: 'text-slate-700 dark:text-slate-200',
    teal: 'text-teal-600 dark:text-teal-400',
    amber: 'text-amber-600 dark:text-amber-400',
    emerald: 'text-emerald-600 dark:text-emerald-400',
    violet: 'text-violet-600 dark:text-violet-400',
  };
  return (
    <div className="p-4 rounded-2xl bg-white dark:bg-[#131b2e] border border-slate-200 dark:border-slate-800 shadow-sm">
      <div className="flex items-center gap-2 mb-2 text-slate-500">
        {icon}
        <span className="text-[11px] font-semibold uppercase tracking-wide">{label}</span>
      </div>
      <p className={`text-2xl font-extrabold tracking-tight ${tones[tone]}`}>
        {value}
        {suffix ? <span className="text-sm font-semibold text-slate-400 ml-1">{suffix}</span> : null}
      </p>
      {hint ? <p className="text-[11px] text-slate-500 mt-1">{hint}</p> : null}
    </div>
  );
}

export default function PrepUsagePage() {
  const [data, setData] = useState<PrepUsageRollup | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rollup = await fetchPrepUsage();
      setData(rollup);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load prep usage.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const totals = data?.totals;
  const completionPct =
    totals && totals.topicsVisited > 0
      ? Math.round((totals.topicsCompleted / totals.topicsVisited) * 100)
      : null;

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-teal-600 dark:text-teal-400">Prep usage</p>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white mt-1">
            Prep Tracker
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {data?.scopeLine || 'Placement Prep consumption — topics visited, completed and quizzes attempted.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data ? (
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${scopeChipClasses[data.scope]}`}>
              {scopeChipLabels[data.scope]}
            </span>
          ) : null}
          <button
            onClick={() => setReloadKey((k) => k + 1)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div className="p-4 rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-900/20 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-rose-700 dark:text-rose-300">Couldn't load prep usage</p>
            <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">{error}</p>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="w-8 h-8 border-2 border-teal-400 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : null}

      {data && totals && !loading ? (
        <>
          {data.truncated && data.note ? (
            <div className="p-4 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-amber-700 dark:text-amber-300">Roll-up is partial</p>
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{data.note}</p>
              </div>
            </div>
          ) : null}

          {/* Active learners share */}
          {data.scope !== 'own' ? (
            <div className="p-4 rounded-2xl bg-white dark:bg-[#131b2e] border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="flex items-center justify-between gap-4 mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Active learners</span>
                <span className="text-xs font-bold text-teal-600 dark:text-teal-400">
                  {totals.activeLearners} of {totals.learners}
                  {totals.learners > 0 ? ` · ${Math.round((totals.activeLearners / totals.learners) * 100)}%` : ''}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-teal-500 transition-all"
                  style={{ width: `${totals.learners > 0 ? Math.min(100, (totals.activeLearners / totals.learners) * 100) : 0}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                {totals.activeLearners === 0
                  ? 'No learner in scope has recorded prep progress yet.'
                  : `${totals.activeLearners} of ${totals.learners} learners in scope recorded at least one topic visit.`}
              </p>
            </div>
          ) : null}

          {/* Stat grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {data.scope !== 'own' ? (
              <StatCard
                label="Learners"
                value={String(totals.learners)}
                icon={<GraduationCap className="w-4 h-4" />}
                tone="violet"
                hint="students in scope"
              />
            ) : null}
            <StatCard
              label="Topics visited"
              value={String(totals.topicsVisited)}
              icon={<Activity className="w-4 h-4" />}
              tone="teal"
              hint={data.scope === 'own' ? 'across your visits' : 'visits across the roll-up'}
            />
            <StatCard
              label="Topics completed"
              value={String(totals.topicsCompleted)}
              icon={<CheckCircle2 className="w-4 h-4" />}
              tone="emerald"
              suffix={completionPct !== null && totals.topicsVisited > 0 ? `${completionPct}%` : undefined}
              hint={completionPct !== null && totals.topicsVisited > 0 ? 'of topics visited' : undefined}
            />
            <StatCard
              label="Quizzes attempted"
              value={String(totals.quizzesAttempted)}
              icon={<HelpCircle className="w-4 h-4" />}
              tone="amber"
              hint={totals.quizzesAverageScore !== null ? `avg score ${totals.quizzesAverageScore}` : 'n/a'}
            />
          </div>

          {/* Footer / last visit */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Last activity:</span>{' '}
              {formatLastVisited(totals.lastVisitedAt)}
            </div>
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              Freshly generated at {new Date(data.generatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} ·
              counts come from learner topic visits recorded in Placement Prep
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
