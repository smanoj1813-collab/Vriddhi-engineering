// functions/test/questionDuplicate.test.ts
//
// Unit tests for the duplicate guard behind the AI question generator
// (functions/src/questionDuplicate.ts): text normalization, shingle-based
// similarity, and the matched-question reporting.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  normalizeQuestionText,
  questionSimilarity,
  findDuplicateMatches,
  DUPLICATE_THRESHOLD,
  MAX_DUPLICATE_MATCHES,
} from '../src/questionDuplicate'

describe('normalizeQuestionText', () => {
  it('lowercases, strips punctuation and collapses whitespace', () => {
    assert.equal(
      normalizeQuestionText('  What is the CAPACITY of a Capacitor?!  '),
      'what is the capacity of a capacitor'
    )
  })

  it('strips diacritics and non-letter characters', () => {
    assert.equal(normalizeQuestionText('Cardiolobano — résumé'), 'cardiolobano resume')
  })

  it('handles empty and non-string input', () => {
    assert.equal(normalizeQuestionText(''), '')
    assert.equal(normalizeQuestionText(null), '')
    assert.equal(normalizeQuestionText(undefined), '')
  })
})

describe('questionSimilarity', () => {
  it('returns 1 for identical questions (any casing / punctuation)', () => {
    assert.equal(questionSimilarity('What is the kinetic energy?', 'what is the kinetic energy?'), 1)
  })

  it('returns 0 for unrelated questions', () => {
    assert.equal(
      questionSimilarity('Write the Newtonian second law.', 'Explain the photoelectric effect.'),
      0
    )
  })

  it('scores a near-paraphrase well above the threshold', () => {
    const a = 'State Newton’s second law of motion in words.'
    const b = 'State Newton’s second law of motion in words using symbols.'
    const similarity = questionSimilarity(a, b)
    assert.ok(similarity >= DUPLICATE_THRESHOLD, `expected >= ${DUPLICATE_THRESHOLD}, got ${similarity}`)
  })

  it('scores distinct questions on the same topic below the threshold', () => {
    const a = 'State Newton’s second law of motion in words.'
    const b = 'Calculate the acceleration of a 2 kg mass under a 10 N force.'
    assert.ok(questionSimilarity(a, b) < DUPLICATE_THRESHOLD)
  })

  it('respects threshold-0 for empty input', () => {
    assert.equal(questionSimilarity('', 'anything at all'), 0)
  })
})

describe('findDuplicateMatches', () => {
  const bank = [
    { id: 'q1', text: 'State Newton’s second law of motion in words.' },
    { id: 'q2', text: 'Explain the photoelectric effect.' },
    { id: 'q3', text: 'Compute the kinetic energy of a moving object.' },
  ]

  it('returns only bank entries above threshold, best match first', () => {
    const matches = findDuplicateMatches('State Newton’s second law of motion in words.', bank)
    assert.equal(matches.length, 1)
    assert.equal(matches[0].id, 'q1')
    assert.equal(matches[0].similarity, 1)
  })

  it('returns nothing for a distinct question', () => {
    const matches = findDuplicateMatches('Explain capacitive coupling in circuits.', bank)
    assert.deepEqual(matches, [])
  })

  it('caps the number of matches at MAX_DUPLICATE_MATCHES', () => {
    const manyBank = Array.from({ length: 10 }, (_, i) => ({
      id: `q${i}`,
      text: 'What is the kinetic energy of a moving object?',
    }))
    const matches = findDuplicateMatches('What is the kinetic energy of a moving object?', manyBank, 0.55)
    assert.equal(matches.length, MAX_DUPLICATE_MATCHES)
  })

  it('reports matches below the default threshold only when asked', () => {
    // Same concept, genuinely different phrasing — ~0.44 similarity, below the
    // flag threshold (similar questions pass; only near-duplicates flag).
    const weak = [{ id: 'q9', text: 'Explain Newton’s first law of motion using an example.' }]
    const target = 'State Newton’s first law of motion.'
    const similarity = questionSimilarity(target, weak[0].text)
    assert.ok(similarity >= 0.2 && similarity < DUPLICATE_THRESHOLD, `expected 0.2<=s<threshold, got ${similarity}`)
    assert.deepEqual(findDuplicateMatches(target, weak), [])
    const lowered = findDuplicateMatches(target, weak, 0.2)
    assert.equal(lowered.length, 1)
    assert.equal(lowered[0].id, 'q9')
  })
})
