// functions/test/prepUsage.test.ts
//
// Unit tests for the pure aggregation behind the scoped prep-usage roll-up
// (GET /prep/usage): how one learner's topic-visit entries fold into totals,
// how roll-ups merge, and how the reported average is computed.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  summarizeProgressEntry,
  mergeUsageTotals,
  averageQuizScore,
  emptyUsageTotals,
} from '../src/prepUsage'

describe('summarizeProgressEntry', () => {
  it('returns empty totals for a missing or malformed topics map', () => {
    assert.deepEqual(summarizeProgressEntry(undefined), emptyUsageTotals())
    assert.deepEqual(summarizeProgressEntry(null), emptyUsageTotals())
    assert.deepEqual(summarizeProgressEntry('not-an-object'), emptyUsageTotals())
    assert.deepEqual(summarizeProgressEntry([]), emptyUsageTotals())
  })

  it('counts visited and completed topics and tracks the latest visit', () => {
    const totals = summarizeProgressEntry({
      t1: { lastVisitedAt: '2026-12-01T10:00:00Z', completed: true },
      t2: { lastVisitedAt: '2026-12-10T10:00:00Z', completed: false },
      t3: { lastVisitedAt: '2026-11-30T10:00:00Z', completed: true },
    })
    assert.equal(totals.topicsVisited, 3)
    assert.equal(totals.topicsCompleted, 2)
    assert.equal(totals.lastVisitedAt, '2026-12-10T10:00:00Z')
  })

  it('counts a quiz attempt when the entry carries a score or a completion marker', () => {
    const totals = summarizeProgressEntry({
      t1: { quizScore: 3, quizTotal: 4, quizCompletedAt: '2026-12-01T10:00:00Z' },
      t2: { quizCompletedAt: '2026-12-02T10:00:00Z' }, // no score = attempt without a number
      t3: { lastVisitedAt: '2026-12-03T10:00:00Z' },
    })
    assert.equal(totals.quizzesAttempted, 2)
    assert.equal(totals.quizScoreSum, 3)
    assert.equal(totals.quizScoreCount, 1)
  })

  it('ignores non-numeric quiz scores when averaging', () => {
    const totals = summarizeProgressEntry({
      t1: { quizScore: 'wrong', quizCompletedAt: '2026-12-01T10:00:00Z' },
      t2: { quizScore: Number.NaN },
      t3: { quizScore: 5 },
    })
    assert.equal(totals.quizzesAttempted, 3)
    assert.equal(totals.quizScoreCount, 1)
    assert.equal(totals.quizScoreSum, 5)
  })

  it('keeps the latest lastVisitedAt across string comparisons', () => {
    const totals = summarizeProgressEntry({
      t1: { lastVisitedAt: '2026-12-20T23:59:59Z' },
      t2: { lastVisitedAt: '2026-12-19T10:00:00Z' },
    })
    assert.equal(totals.lastVisitedAt, '2026-12-20T23:59:59Z')
  })
})

describe('mergeUsageTotals', () => {
  it('sums totals and keeps the newest lastVisitedAt', () => {
    const a = summarizeProgressEntry({
      t1: { lastVisitedAt: '2026-12-01T10:00:00Z', completed: true, quizScore: 2 },
    })
    const b = summarizeProgressEntry({
      t2: { lastVisitedAt: '2026-12-09T10:00:00Z', completed: true, quizScore: 4 },
      t3: { lastVisitedAt: '2026-12-05T10:00:00Z' },
    })
    const merged = mergeUsageTotals(a, b)
    assert.equal(merged.topicsVisited, 3)
    assert.equal(merged.topicsCompleted, 2)
    assert.equal(merged.quizzesAttempted, 2)
    assert.equal(merged.quizScoreCount, 2)
    assert.equal(merged.quizScoreSum, 6)
    assert.equal(merged.lastVisitedAt, '2026-12-09T10:00:00Z')
  })

  it('handles a side with no visits at all', () => {
    const merged = mergeUsageTotals(summarizeProgressEntry(undefined), summarizeProgressEntry({
      t1: { lastVisitedAt: '2026-12-01T10:00:00Z' },
    }))
    assert.deepEqual(merged, summarizeProgressEntry({
      t1: { lastVisitedAt: '2026-12-01T10:00:00Z' },
    }))
  })
})

describe('averageQuizScore', () => {
  it('rounds the mean to two decimals', () => {
    assert.equal(averageQuizScore({ quizScoreSum: 5, quizScoreCount: 2 }), 2.5)
    assert.equal(averageQuizScore({ quizScoreSum: 10, quizScoreCount: 3 }), 3.33)
  })

  it('returns null when nothing was scored', () => {
    assert.equal(averageQuizScore({ quizScoreSum: 0, quizScoreCount: 0 }), null)
  })
})
