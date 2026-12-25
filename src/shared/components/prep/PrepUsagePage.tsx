// src/shared/components/prep/PrepUsagePage.tsx
//
// Prep & Practice — the consolidated learner-analytics view.
//
// One page connecting the three student-facing surfaces: prep progress
// (topics visited/completed/quizzes), assessment results (tests attempted /
// graded / average score) and assignment completion (expected/submitted/
// graded). The scope is decided server-side from the caller's role and pinned
// to the college:
//
//   faculty / mentor / employee / hod / admin  → 'department' — every student
//                                                 in the caller's department
//                                                 (with per-student rows)
//   principal / superadmin                       → 'college' — every student
//                                                 (with branch-wise and
//                                                 batch-wise tables)
//
// The page only renders — it never asks a scope question.
import { useCallback, useEffect, useState } from 'react';
import * as XLSX from '@e965/xlsx';
import {
  RefreshCw,
  GraduationCap,
  CheckCircle2,
  HelpCircle,
  Activity,
  AlertTriangle,
  ClipboardList,
  FileDownload,
  CalendarClock,
} from 'lucide-react';
import {
  fetchLearnerAnalytics,
  type LearnerProgressAnalytics,
  type LearnerProgressStudent,
  type LearnerProgressGroupRow,
} from '@/shared/services/prepContentService';

const scopeChipLabels: Record<LearnerProgressAnalytics['scope'], string> = {
  department: 'Department',
  college: 'College-wide',
};

const scopeChipClasses: Record<LearnerProgressAnalytics['scope'], string> = {
  department: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300 border-teal-200 dark:border-teal-800',
  college: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300 border-violet-200 dark:border-violet-800',
};

function formatLastVisited(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function formatNumber(value: number | null): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString();
}

function formatPct(value: number | null): string {
  if (value === null || value === undefined) return '—';
  return `${value}%`;
}

function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'slate',
}: {
  label: string;
  value: string;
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
      <p className={`text-2xl font-extrabold tracking-tight ${tones[tone]}`}>{value}</p>
      {hint ? <p className="text-[11px] text-slate-500 mt-1">{hint}</p> : null}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-sm font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">{children}</h2>;
}

function formatRowDisplayName(name: string): string {
  const trimmed = name.trim();
  return trimmed || 'Unnamed student';
}

// ── Excel export ────────────────────────────────────────────────────────────

function buildWorkbook(data: LearnerProgressAnalytics) {
  const totals = data.totals;
  const date = new Date().toISOString().slice(0, 10);

  const summaryRows: Array<Array<string | number>> = [
    ['Prep & Practice — Learner progress'],
    ['Scope', data.scopeLine],
    ['Scope label', scopeChipLabels[data.scope]],
    ['Generated', data.generatedAt],
    [],
    ['Key metrics'],
    ['Learners', totals.learners],
    ['Active learners (touched prep, tests or assignments)', totals.activeLearners],
    ['Topics visited', totals.topicsVisited],
    ['Topics completed', totals.topicsCompleted],
    ['Topic completion', totals.topicsCompletionPct === null ? '' : `${totals.topicsCompletionPct}%`],
    ['Quizzes attempted', totals.quizzesAttempted],
    ['Average quiz score', totals.avgQuizScore ?? ''],
    ['Tests attempted', totals.testsAttempted],
    ['Graded tests', totals.gradedTests],
    ['Average test score', totals.avgTestPercentage === null ? '' : `${totals.avgTestPercentage}%`],
    ['Assignments expected', totals.assignmentsExpected],
    ['Assignments submitted', totals.assignmentsSubmitted],
    ['Assignments late', totals.assignmentsLate],
    ['Assignments graded', totals.assignmentsGraded],
    ['Assignment completion', totals.assignmentCompletionPct === null ? '' : `${totals.assignmentCompletionPct}%`],
    ['Last activity', data.totals.lastVisitedAt ?? ''],
  ];
  if (data.note) summaryRows.push([], ['Note'], [data.note]);

  const summary = XLSX.utils.aoa_to_sheet(summaryRows);
  summary['!cols'] = [{ wch: 48 }, { wch: 64 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, summary, 'Summary');

  const scopeLabel = data.scope === 'department'
    ? data.scopeLine.replace(/^Showing learner progress for learners in /, '').replace(/\.$/, '')
    : 'College-wide';

  if (data.scope === 'department' && Array.isArray(data.students)) {
    const headers = [
      'Student', 'Branch', 'Batch',
      'Topics visited', 'Topics completed', 'Quizzes', 'Avg quiz score',
      'Tests attempted', 'Graded tests', 'Avg test score %',
      'Assignments expected', 'Submitted', 'Late', 'Graded',
    ];
    const rows = data.students.map((s) => [
      s.name, s.branch, s.batch,
      s.prep.read ? s.prep.topicsVisited : '—',
      s.prep.read ? s.prep.topicsCompleted : '—',
      s.prep.read ? s.prep.quizzesAttempted : '—',
      s.avgQuiz ?? '—',
      s.assessments.testsAttempted,
      s.assessments.graded,
      s.avgTestPct ?? '—',
      s.assignments.expected,
      s.assignments.submitted,
      s.assignments.late,
      s.assignments.graded,
    ]);
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 17 }, { wch: 10 }, { wch: 15 }, { wch: 16 }, { wch: 15 }, { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 10 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(workbook, ws, 'Students');
  }

  if (data.scope === 'college' && Array.isArray(data.branches) && Array.isArray(data.batches)) {
    const groupHeaders = [
      'Group', 'Learners', 'Active', 'Topics completed', 'Quizzes', 'Avg quiz', 'Tests attempted', 'Avg test %', 'Assignments expected', 'Submitted', 'Completion %',
    ];
    const groupRow = (r: LearnerProgressGroupRow) => [
      r.label, r.learners, r.activeLearners, r.topicsCompleted, r.quizzesAttempted, r.avgQuizScore ?? '—', r.testsAttempted, r.avgTestPercentage ?? '—', r.assignmentsExpected, r.assignmentsSubmitted, r.assignmentCompletionPct ?? '—',
    ];
    const branchSheet = XLSX.utils.aoa_to_sheet([groupHeaders, ...data.branches.map(groupRow)]);
    branchSheet['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 10 }, { wch: 19 }, { wch: 10 }, { wch: 11 }, { wch: 18 }, { wch: 12 }, { wch: 18 }, { wch: 12 }, { wch: 15 }];
    XLSX.utils.book_append_sheet(workbook, branchSheet, 'By Branch');
    const batchSheet = XLSX.utils.aoa_to_sheet([groupHeaders, ...data.batches.map(groupRow)]);
    batchSheet['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 10 }, { wch: 19 }, { wch: 10 }, { wch: 11 }, { wch: 18 }, { wch: 12 }, { wch: 18 }, { wch: 12 }, { wch: 15 }];
    XLSX.utils.book_append_sheet(workbook, batchSheet, 'By Batch');
  }

  const fileName = `Prep & Practice — ${scopeLabel} — ${date}.xlsx`.replace(/[^\w\- .\&()]+/g, '').trim();
  return { workbook, fileName };
}

// ── Page ────────────────────────────────────────────────────────────────────

export default function PrepUsagePage() {
  const [data, setData] = useState<LearnerProgressAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const analytics = await fetchLearnerAnalytics();
      setData(analytics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load learner progress.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const handleExport = () => {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const { workbook, fileName } = buildWorkbook(data);
      XLSX.writeFile(workbook, fileName);
    } finally {
      setExporting(false);
    }
  };

  const totals = data?.totals;
  const completionPct = totals?.topicsCompletionPct ?? null;
  const assignmentPct = totals?.assignmentCompletionPct ?? null;
  const scope = data?.scope;
  const students = data?.students
    ? [...data.students].sort((a, b) => a.name.localeCompare(b.name))
    : [];

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-teal-600 dark:text-teal-400">Prep &amp; Practice</p>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white mt-1">
            Prep &amp; Practice
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {data?.scopeLine || 'Prep progress, assessment results and assignment completion — one view of learner progress.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data && scope ? (
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${scopeChipClasses[scope]}`}>
              {scopeChipLabels[scope]}
            </span>
          ) : null}
          <button
            onClick={handleExport}
            disabled={!data || loading || exporting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
          >
            <FileDownload className="w-3.5 h-3.5" />
            {exporting ? 'Preparing…' : 'Download Excel'}
          </button>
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
            <p className="text-sm font-bold text-rose-700 dark:text-rose-300">Couldn&apos;t load learner progress</p>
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
                ? 'No learner in scope has recorded any prep progress, test attempt or assignment submission yet.'
                : `${totals.activeLearners} of ${totals.learners} learners in scope recorded prep progress, a test attempt or an assignment submission.`}
            </p>
          </div>

          {/* Stat grid */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <StatCard label="Learners" value={formatNumber(totals.learners)} icon={<GraduationCap className="w-4 h-4" />} tone="violet" hint="students in scope" />
            <StatCard
              label="Active learners"
              value={formatNumber(totals.activeLearners)}
              icon={<Activity className="w-4 h-4" />}
              tone="teal"
              hint="touched prep · tests · assignments"
            />
            <StatCard
              label="Topics completed"
              value={formatNumber(totals.topicsCompleted)}
              icon={<CheckCircle2 className="w-4 h-4" />}
              tone="emerald"
              hint={completionPct !== null && totals.topicsVisited > 0 ? `${completionPct}% of topics visited (${totals.topicsVisited})` : `${totals.topicsVisited} visited`}
            />
            <StatCard
              label="Quizzes attempted"
              value={formatNumber(totals.quizzesAttempted)}
              icon={<HelpCircle className="w-4 h-4" />}
              tone="amber"
              hint={totals.avgQuizScore !== null ? `avg score ${totals.avgQuizScore}` : 'n/a'}
            />
            <StatCard
              label="Tests attempted"
              value={formatNumber(totals.testsAttempted)}
              icon={<ClipboardList className="w-4 h-4" />}
              tone="slate"
              hint={totals.avgTestPercentage !== null ? `avg ${totals.avgTestPercentage}% · ${totals.gradedTests} graded` : `${totals.gradedTests} graded`}
            />
            <StatCard
              label="Assignments submitted"
              value={formatNumber(totals.assignmentsSubmitted)}
              icon={<CalendarClock className="w-4 h-4" />}
              tone="emerald"
              hint={assignmentPct !== null ? `${assignmentPct}% of ${totals.assignmentsExpected} expected · ${totals.assignmentsLate} late` : 'no assignments in scope'}
            />
          </div>

          {scope === 'department' ? (
            <div className="space-y-3">
              <SectionTitle>Individual students</SectionTitle>
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2e] shadow-sm">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-4 py-2.5 font-semibold">Student</th>
                      <th className="px-3 py-2.5 font-semibold">Branch</th>
                      <th className="px-3 py-2.5 font-semibold">Batch</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Topics</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Completed</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Quizzes</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Avg quiz</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Tests</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Avg test %</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Assignments</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-8 text-center text-sm text-slate-400">
                          No students in scope.
                        </td>
                      </tr>
                    ) : (
                      students.map((student) => (
                        <StudentRow key={student.uid || student.name} student={student} />
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {data.truncated ? (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  {students.length} student{students.length === 1 ? '' : 's'} in scope · prep progress shown for the first {students.filter((s) => s.prep.read).length} learners (read cap)
                </p>
              ) : (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  {students.length} student{students.length === 1 ? '' : 's'} in scope
                </p>
              )}
            </div>
          ) : null}

          {scope === 'college' ? (
            <div className="space-y-5">
              {data.branches && data.branches.length > 0 ? (
                <GroupTable title="Branch-wise" rows={data.branches} />
              ) : null}
              {data.batches && data.batches.length > 0 ? (
                <GroupTable title="Batch-wise" rows={data.batches} />
              ) : null}
            </div>
          ) : null}

          {/* Footer / last visit */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Last activity:</span>{' '}
              {formatLastVisited(totals.lastVisitedAt)}
            </div>
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              Freshly generated at {new Date(data.generatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} ·
              counts come from prep progress, assessment results and assignment submissions
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function StudentRow({ student }: { student: LearnerProgressStudent }) {
  const prep = student.prep;
  return (
    <tr className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/30">
      <td className="px-4 py-2.5">
        <p className="font-semibold text-slate-800 dark:text-slate-100">{formatRowDisplayName(student.name)}</p>
        <p className="text-[10px] text-slate-400 dark:text-slate-500">{student.uid || 'no linked account'}</p>
      </td>
      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{student.branch || '—'}</td>
      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{student.batch || '—'}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{prep.read ? formatNumber(prep.topicsVisited) : '—'}</td>
      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">{prep.read ? formatNumber(prep.topicsCompleted) : '—'}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{prep.read ? formatNumber(prep.quizzesAttempted) : '—'}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{student.avgQuiz ?? '—'}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(student.assessments.testsAttempted)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{student.avgTestPct === null ? '—' : `${student.avgTestPct}%`}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">
        <span className="text-slate-700 dark:text-slate-200">{student.assignments.submitted}</span>
        <span className="text-slate-400 text-xs"> / {student.assignments.expected}</span>
        {student.assignments.graded > 0 ? <span className="text-xs text-emerald-600 dark:text-emerald-400 ml-1">({student.assignments.graded}g)</span> : null}
      </td>
    </tr>
  );
}

function GroupTable({ title, rows }: { title: string; rows: LearnerProgressGroupRow[] }) {
  return (
    <div className="space-y-2">
      <SectionTitle>{title}</SectionTitle>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2e] shadow-sm">
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-2.5 font-semibold">Group</th>
              <th className="px-3 py-2.5 font-semibold text-right">Learners</th>
              <th className="px-3 py-2.5 font-semibold text-right">Active</th>
              <th className="px-3 py-2.5 font-semibold text-right">Topics done</th>
              <th className="px-3 py-2.5 font-semibold text-right">Quizzes</th>
              <th className="px-3 py-2.5 font-semibold text-right">Tests</th>
              <th className="px-3 py-2.5 font-semibold text-right">Avg test %</th>
              <th className="px-3 py-2.5 font-semibold text-right">Assignments</th>
              <th className="px-3 py-2.5 font-semibold text-right">Completion</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/30">
                <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-100">{row.label}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">{row.learners}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-teal-600 dark:text-teal-400">{row.activeLearners}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{row.topicsCompleted}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{row.quizzesAttempted}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{row.testsAttempted}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{row.avgTestPercentage ?? '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{row.assignmentsSubmitted}<span className="text-slate-400 text-xs"> / {row.assignmentsExpected}</span></td>
                <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">{formatPct(row.assignmentCompletionPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
