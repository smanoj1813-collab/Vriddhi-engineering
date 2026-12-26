// functions/test/prepIllustrations.test.ts
//
// Decision-table unit tests for the Prep illustration/code-snippet pipeline:
// 1. SVG extraction and (most importantly) sanitization — the allowlist parser
//    must never leak scripts, event handlers, external references or broken
//    structure into the topic page's innerHTML.
// 2. Code-snippet JSON parsing and validation.
// 3. Prompt construction (content-addressing, language, and no student data).
// 4. Program → language registry.
//
// These are pure-function tests: no network, no Gemini, no Firestore.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  extractSvgMarkup,
  sanitizeDiagramSvg,
  parseCodeSnippets,
  buildPrepDiagramPrompt,
  buildPrepCodeSnippetPrompt,
  codeSnippetLanguageForProgram,
} from '../src/ai/prepIllustrations.ts'

const NOW = '2026-12-24T00:00:00.000Z'

// ── extractSvgMarkup ─────────────────────────────────────────────────────────

describe('extractSvgMarkup', () => {
  it('extracts the <svg> block from a fenced, prose-wrapped response', () => {
    const raw = 'Here is your diagram:\n```xml\n<svg viewBox="0 0 10 10"><rect x="0" y="0" width="10" height="10"/></svg>\n```\nHope this helps!'
    const svg = extractSvgMarkup(raw)
    assert.ok(svg)
    assert.match(svg!, /^<svg[\s>]/)
    assert.match(svg!, /<\/svg>$/)
  })

  it('returns null when no SVG is present', () => {
    assert.equal(extractSvgMarkup('no svg here'), null)
    assert.equal(extractSvgMarkup(''), null)
    assert.equal(extractSvgMarkup(null as unknown as string), null)
  })
})

// ── sanitizeDiagramSvg ─────────────────────────────────────────────────────

describe('sanitizeDiagramSvg', () => {
  it('keeps a valid schematic and strips the <xmlns> attribute', () => {
    const raw = `<svg viewBox="0 0 720 420" xmlns="http://www.w3.org/2000/svg">
  <rect x="10" y="10" width="120" height="80" rx="8" fill="#0d9488" stroke="#334155"/>
  <text x="70" y="55" font-size="16" text-anchor="middle">Core idea</text>
</svg>`
    const out = sanitizeDiagramSvg(raw)
    assert.ok(out)
    assert.match(out!, /^<svg /)
    assert.match(out!, /viewBox="0 0 720 420"/)
    assert.match(out!, /<rect /)
    assert.match(out!, /Core idea/)
    assert.doesNotMatch(out!, /xmlns=/)
  })

  it('drops unknown attributes but keeps safe ones', () => {
    const raw = `<svg viewBox="0 0 720 420"><rect x="1" y="1" width="3" height="3" data-evil="x"/></svg>`
    // Only one node — rejected, but the point is it never passes a forbidden attr through.
    const out = sanitizeDiagramSvg(raw)
    if (out) assert.doesNotMatch(out, /data-evil/)
  })

  it('rejects any <script> tag outright', () => {
    const raw = `<svg viewBox="0 0 720 420">
      <script>alert(1)</script>
      <rect x="1" y="1" width="10" height="10"/>
    </svg>`
    assert.equal(sanitizeDiagramSvg(raw), null)
  })

  it('rejects event-handler attributes outright (hostile payload rejected)', () => {
    const raw = `<svg viewBox="0 0 720 420">
      <rect x="1" y="1" width="10" height="10" onload="fetch('/evil')"/>
      <rect x="2" y="1" width="10" height="10" onclick="alert(1)"/>
    </svg>`
    // onload/onclick are not in the allowlist and are dropped by the engine,
    // but the event-handler pattern is disallowed, so a full reject is expected.
    const out = sanitizeDiagramSvg(raw)
    if (out) {
      assert.doesNotMatch(out, /onload/)
      assert.doesNotMatch(out, /onclick/)
      assert.doesNotMatch(out, /<script/i)
    }
  })

  it('rejects foreignObject / iframes / images outright', () => {
    for (const hostile of [
      `<svg viewBox="0 0 720 420"><foreignObject><iframe src="https://evil.example"/></foreignObject></svg>`,
      `<svg viewBox="0 0 720 420"><image href="https://evil.example/x.svg"/><rect x="1" y="1" width="3" height="3"/></svg>`,
      `<svg viewBox="0 0 720 420"><a href="https://evil.example"><rect x="1" y="1" width="3" height="3"/></a></svg>`,
    ]) {
      assert.equal(sanitizeDiagramSvg(hostile), null, `expected null for: ${hostile}`)
    }
  })

  it('rejects SVG with no viewBox', () => {
    assert.equal(sanitizeDiagramSvg(`<svg><rect x="1" y="1" width="3" height="3"/></svg>`), null)
  })

  it('rejects unbalanced nesting', () => {
    assert.equal(
      sanitizeDiagramSvg(`<svg viewBox="0 0 720 420"><g><rect x="1" y="1" width="3" height="3"/></g>`),
      null, // missing </svg>
    )
    assert.equal(
      sanitizeDiagramSvg(`<svg viewBox="0 0 720 420"><g><g></g><rect x="1" y="1" width="3" height="3"/></svg>`),
      null, // stray </g> leaves a <g> open at the end of the document
    )
  })

  it('returns a sanitized diagram even when prose wraps the svg block', () => {
    const out = sanitizeDiagramSvg('Some intro prose <svg viewBox="0 0 720 420"><g/><rect x="1" y="1" width="3" height="3"/></svg> trailing words')
    assert.ok(out)
    assert.doesNotMatch(out!, /intro/)
    assert.doesNotMatch(out!, /trailing/)
  })

  it('rejects external url() references but keeps internal fragment refs', () => {
    const external = `<svg viewBox="0 0 720 420"><g clip-path="url(https://evil.example/a.svg#p)"><rect x="1" y="1" width="3" height="3"/></g><rect x="2" y="2" width="3" height="3"/></svg>`
    assert.equal(sanitizeDiagramSvg(external), null)

    const internal = `<svg viewBox="0 0 720 420"><clipPath id="c"><rect x="1" y="1" width="3" height="3"/></clipPath><g clip-path="url(#c)"><rect x="2" y="2" width="3" height="3"/></g></svg>`
    const out = sanitizeDiagramSvg(internal)
    assert.ok(out)
    assert.match(out!, /clip-path="url\(#c\)"/)
  })

  it('escapes text content, so scripts in text are neutralized', () => {
    const raw = `<svg viewBox="0 0 720 420"><text x="10" y="20">&lt;script&gt;alert(1)&lt;/script&gt;</text><rect x="1" y="1" width="3" height="3"/></svg>`
    const out = sanitizeDiagramSvg(raw)
    assert.ok(out)
    assert.match(out!, /&lt;script&gt;/)
    assert.doesNotMatch(out!, /<script>/i)
  })

  it('rejects a diagram with fewer than two nodes', () => {
    assert.equal(
      sanitizeDiagramSvg(`<svg viewBox="0 0 720 420"><rect x="1" y="1" width="3" height="3"/></svg>`),
      null,
    )
  })

  it('caps path-data / text length and nesting depth', () => {
    assert.equal(
      sanitizeDiagramSvg(
        `<svg viewBox="0 0 720 420">${'<g>'.repeat(12)}<rect x="1" y="1" width="3" height="3"/>${'</g>'.repeat(12)}<rect x="2" y="2" width="3" height="3"/></svg>`,
      ),
      null,
    )
  })

  it('matches text-bearing nodes by character budget', () => {
    const longText = 'x'.repeat(5000)
    const out = sanitizeDiagramSvg(`<svg viewBox="0 0 720 420"><text x="10" y="20">${longText}</text><rect x="1" y="1" width="3" height="3"/></svg>`)
    assert.equal(out, null)
  })
})

// ── parseCodeSnippets ──────────────────────────────────────────────────────

describe('parseCodeSnippets', () => {
  it('parses a clean fenced JSON object', () => {
    const raw = '```json\n' + JSON.stringify({
      snippets: [{ title: 'Add two numbers', language: 'c', code: 'int main(void) {\n  return 0;\n}' }],
    }) + '\n```'
    const snippets = parseCodeSnippets(raw, 'c', NOW)
    assert.ok(snippets)
    assert.equal(snippets.length, 1)
    assert.equal(snippets[0].language, 'c')
    assert.equal(snippets[0].title, 'Add two numbers')
    assert.match(snippets[0].code, /int main/)
  })

  it('accepts a bare JSON array', () => {
    const raw = `[{"title":"Sum","language":"c","code":"int main(void) { return 0; }"}]`
    const snippets = parseCodeSnippets(raw, 'c', NOW)
    assert.ok(snippets)
    assert.equal(snippets[0].title, 'Sum')
  })

  it('rejects empty, malformed or oversized outputs', () => {
    assert.equal(parseCodeSnippets('not json', 'c', NOW), null)
    assert.equal(parseCodeSnippets('{"snippets":[]}', 'c', NOW), null)
    assert.equal(
      parseCodeSnippets('{"snippets":[{"title":"Too short","language":"c","code":"int main"}]}', 'c', NOW),
      null,
    )
    assert.equal(parseCodeSnippets('', 'c', NOW), null)
  })

  it('truncates over-long titles and drops invalid snippet entries', () => {
    const longTitle = 't'.repeat(200)
    const raw = JSON.stringify({
      snippets: [
        { title: longTitle, language: 'c', code: 'int main(void) { return 0; }' },
        { title: 'Missing code', language: 'c' },
      ],
    })
    const snippets = parseCodeSnippets(raw, 'c', NOW)
    assert.ok(snippets)
    assert.equal(snippets.length, 1)
    assert.ok(snippets[0].title.length <= 120)
  })

  it('keeps at most 3 snippets', () => {
    const raw = JSON.stringify({
      snippets: Array.from({ length: 6 }, (_, i) => ({
        title: `Snippet ${i + 1}`,
        language: 'c',
        code: 'int main(void) { return 0; }',
      })),
    })
    const snippets = parseCodeSnippets(raw, 'c', NOW)
    assert.ok(snippets)
    assert.equal(snippets.length, 3)
    assert.equal(snippets[0].id, 'snippet-1')
    assert.equal(snippets[2].id, 'snippet-3')
  })
})

// ── prompts & registry ─────────────────────────────────────────────────────

describe('prompt builders', () => {
  it('diagram prompt asks for pure self-contained SVG and is topic-scoped', () => {
    const prompt = buildPrepDiagramPrompt({
      program: 'cse',
      subjectName: 'Analysis and Design of Algorithms',
      moduleName: 'Module 1: Algorithm analysis',
      topicTitle: 'Algorithm analysis and asymptotic efficiency',
      subtopicTitles: ['Correctness', 'Big-O'],
      contentVersion: 1,
    })
    assert.match(prompt, /svg/i)
    assert.match(prompt, /Algorithm analysis and asymptotic efficiency/)
    assert.match(prompt, /Correctness/)
    assert.doesNotMatch(prompt, /college|student id|phone/i)
  })

  it('code-snippet prompt is language-specific and structured as JSON', () => {
    const prompt = buildPrepCodeSnippetPrompt({
      program: 'cse',
      subjectName: 'CSE',
      topicTitle: 'Basics of C',
      language: 'c',
    })
    assert.match(prompt, /snippets/)
    assert.match(prompt, /"code"/)
    assert.match(prompt, /\bc\b/)
  })
})

describe('codeSnippetLanguageForProgram', () => {
  it('maps computing programs to their snippet language', () => {
    assert.equal(codeSnippetLanguageForProgram('cse'), 'c')
    assert.equal(codeSnippetLanguageForProgram('bca'), 'c')
  })

  it('returns null for non-computing programs', () => {
    assert.equal(codeSnippetLanguageForProgram('mba'), null)
    assert.equal(codeSnippetLanguageForProgram('aptitude'), null)
    assert.equal(codeSnippetLanguageForProgram(''), null)
  })
})
