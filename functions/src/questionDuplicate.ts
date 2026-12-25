// functions/src/questionDuplicate.ts
//
// Pure, dependency-free duplicate detection for AI-generated questions.
//
// The AI generator can produce questions that are essentially the same as ones
// already in the bank. This module answers the single question: "is this new
// question materially the same as an existing one?" — similar-but-distinct
// questions pass (similarity under threshold), near-duplicates get flagged.
//
// No AI provider calls, no Firestore reads — the route loads the bank sample
// and calls these pure functions. Unit-testable in isolation.

/** Lowercase, Unicode-normalized, punctuation-stripped, whitespace-collapsed. */
export function normalizeQuestionText(text: unknown): string {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip combining marks (diacritics)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Number of words per 3-gram shingle. */
function shinglesOf(tokens: string[], n: number): Set<string> {
  const set = new Set<string>()
  if (tokens.length === 0) return set
  if (tokens.length <= n) {
    set.add(tokens.join(' '))
    return set
  }
  for (let i = 0; i < tokens.length - n + 1; i += 1) {
    set.add(tokens.slice(i, i + n).join(' '))
  }
  return set
}

/** Jaccard similarity of normalized 3-gram shingles (0..1). 1 = same question. */
export function questionSimilarity(a: unknown, b: unknown): number {
  const na = normalizeQuestionText(a)
  const nb = normalizeQuestionText(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  const sa = shinglesOf(na.split(' '), 3)
  const sb = shinglesOf(nb.split(' '), 3)
  if (sa.size === 0 || sb.size === 0) return 0
  let intersection = 0
  for (const shingle of sa) if (sb.has(shingle)) intersection += 1
  return intersection / (sa.size + sb.size - intersection)
}

export interface DuplicateBankEntry {
  id: string
  text: string
}

export interface DuplicateMatch {
  id: string
  similarity: number
}

/** Similarity at which a generated question is considered a near-duplicate. */
export const DUPLICATE_THRESHOLD = 0.55

/** Upper bound on matches returned per generated question (best matches first). */
export const MAX_DUPLICATE_MATCHES = 3

function roundToTwo(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Return the bank entries similar to the generated text, best match first,
 * capped at MAX_DUPLICATE_MATCHES. The caller decides what the flag means.
 */
export function findDuplicateMatches(
  generatedText: unknown,
  bank: DuplicateBankEntry[],
  threshold: number = DUPLICATE_THRESHOLD,
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = []
  for (const entry of bank) {
    const similarity = questionSimilarity(generatedText, entry.text)
    if (similarity >= threshold) {
      matches.push({ id: entry.id, similarity: roundToTwo(similarity) })
    }
  }
  matches.sort((a, b) => b.similarity - a.similarity)
  return matches.slice(0, MAX_DUPLICATE_MATCHES)
}
