/** Pass only published records. Missing credit/point data means the GPA is
 * unknown, not zero. Explicitly non-credit courses do not affect the average. */
export function transcriptGpa(records: readonly { credits?: number; gradePoint?: number }[]): string {
  let credits = 0
  let weighted = 0
  for (const row of records) {
    if (row.credits === 0) continue
    if (row.credits == null || !Number.isFinite(row.credits) || row.credits < 0 ||
        row.gradePoint == null || !Number.isFinite(row.gradePoint) || row.gradePoint < 0 || row.gradePoint > 10) return '—'
    credits += row.credits
    weighted += row.credits * row.gradePoint
  }
  return credits > 0 ? (weighted / credits).toFixed(2) : '—'
}
