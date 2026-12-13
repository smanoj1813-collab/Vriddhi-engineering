import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcriptGpa } from './utils/transcript'

test('transcript combines all applicable credits rather than substituting latest SGPA', () => {
  const first = { semester: 1, credits: 4, gradePoint: 8 }
  const next = { semester: 2, credits: 2, gradePoint: 5 }
  assert.equal(transcriptGpa([next]), '5.00')
  assert.equal(transcriptGpa([first, next, { credits: 0 }]), '7.00')
  assert.equal(transcriptGpa([first, { credits: 4, gradePoint: 0 }]), '4.00')
  assert.equal(transcriptGpa([first, { credits: 4 }]), '—')
  assert.equal(transcriptGpa([]), '—')
})
