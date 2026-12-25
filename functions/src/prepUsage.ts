// functions/src/prepUsage.ts
//
// Pure aggregation for the scoped prep-usage roll-up (GET /prep/usage).
//
// The three levels are decided server-side by the route:
//   'own'       — the caller's own prep_progress doc (faculty/mentor/employee)
//   'department'— every student in the caller's department
//   'college'   — every student in the caller's college
//
// A roll-up can only count what the data supports, so per-subject breakdowns
// are deliberately not computed: prep_progress/{uid} is keyed by topicId
// with no cheap topic→subject map. Totals are the honest unit.
//
// Kept dependency-free so it is unit-testable without Firebase.

/** Per-progress-doc / merged roll-up totals. */
export interface UsageTotals {
  topicsVisited: number
  topicsCompleted: number
  quizzesAttempted: number
  quizScoreSum: number
  quizScoreCount: number
  lastVisitedAt: string | null
}

export function emptyUsageTotals(): UsageTotals {
  return {
    topicsVisited: 0,
    topicsCompleted: 0,
    quizzesAttempted: 0,
    quizScoreSum: 0,
    quizScoreCount: 0,
    lastVisitedAt: null,
  }
}

/** Summarise one learner's prep_progress doc ({ topicsCompleted: { [topicId]: entry } }). */
export function summarizeProgressEntry(topicsCompleted: unknown): UsageTotals {
  const totals = emptyUsageTotals()
  if (!topicsCompleted || typeof topicsCompleted !== 'object') return totals
  for (const entry of Object.values(topicsCompleted as Record<string, any>)) {
    if (!entry) continue
    totals.topicsVisited += 1
    if (entry.completed === true) totals.topicsCompleted += 1
    if (entry.quizScore !== undefined || entry.quizCompletedAt) {
      totals.quizzesAttempted += 1
      if (typeof entry.quizScore === 'number' && Number.isFinite(entry.quizScore)) {
        totals.quizScoreSum += entry.quizScore
        totals.quizScoreCount += 1
      }
    }
    if (
      typeof entry.lastVisitedAt === 'string' &&
      (!totals.lastVisitedAt || entry.lastVisitedAt > totals.lastVisitedAt)
    ) {
      totals.lastVisitedAt = entry.lastVisitedAt
    }
  }
  return totals
}

/** Merge one roll-up's totals into another (both are the same unit). */
export function mergeUsageTotals(totals: UsageTotals, added: UsageTotals): UsageTotals {
  const lastVisitedAt =
    totals.lastVisitedAt && added.lastVisitedAt
      ? totals.lastVisitedAt > added.lastVisitedAt
        ? totals.lastVisitedAt
        : added.lastVisitedAt
      : totals.lastVisitedAt || added.lastVisitedAt
  return {
    topicsVisited: totals.topicsVisited + added.topicsVisited,
    topicsCompleted: totals.topicsCompleted + added.topicsCompleted,
    quizzesAttempted: totals.quizzesAttempted + added.quizzesAttempted,
    quizScoreSum: totals.quizScoreSum + added.quizScoreSum,
    quizScoreCount: totals.quizScoreCount + added.quizScoreCount,
    lastVisitedAt,
  }
}

/** Round-half-up, two-decimal average quiz score (null when nothing was scored). */
export function averageQuizScore(totals: Pick<UsageTotals, 'quizScoreSum' | 'quizScoreCount'>): number | null {
  if (totals.quizScoreCount <= 0) return null
  return Math.round((totals.quizScoreSum / totals.quizScoreCount) * 100) / 100
}
