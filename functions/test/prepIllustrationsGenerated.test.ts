// functions/test/prepIllustrationsGenerated.test.ts
//
// Decision-table unit tests for the committed-seed-side illustration registry:
// 1. File serialization (the exact bytes the generator script writes).
// 2. Registry shape validation (defence-in-depth on the committed file).
// 3. attachGeneratedArtifacts — the seed-builder merge (the ONLY touch point
//    the artifacts have on the seed payloads).
// 4. The committed registry itself — imports cleanly and carries no artifacts
//    until the generator writes one.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  serializeGeneratedRegistry,
  assertRegistryShape,
} from '../src/data/generatedArtifactsFormat.ts'
import {
  PREP_ILLUSTRATIONS_GENERATED,
} from '../src/data/prepIllustrationsGenerated.ts'
import { attachGeneratedArtifacts } from '../src/data/engineeringSeedHelpers.ts'
import { buildCseCatalog } from '../src/data/cseSeedHelpers.ts'

const NOW = '2026-12-26T00:00:00.000Z'

const MARKER = 'PREP_ILLUSTRATIONS_GENERATED: Record<string, GeneratedTopicArtifacts> = '

function parseSerializedText(text: string): any {
  const start = text.indexOf(MARKER)
  assert.notEqual(start, -1, 'serialized text must contain the registry export marker')
  return JSON.parse(text.slice(start + MARKER.length))
}

const SAMPLE_DIAGRAM = {
  id: 'diagram-abc',
  title: 'Sample topic',
  caption: 'Schematic overview of Sample topic',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="0" y="0" width="10" height="10"/></svg>',
  model: 'gemini-test',
  promptVersion: 'prep-diagram-v1',
  generatedAt: NOW,
}

const SAMPLE_SNIPPETS = [
  {
    id: 'snippet-1',
    title: 'hello world',
    language: 'c',
    code: '#include <stdio.h>\nint main(void) {\n  printf("hello");\n  return 0;\n}',
    model: 'gemini-test',
    promptVersion: 'prep-code-v1',
    generatedAt: NOW,
  },
]

// ── serializeGeneratedRegistry ────────────────────────────────────────────────

describe('serializeGeneratedRegistry', () => {
  it('round-trips: the written text parses back to the same entries', () => {
    const entries = {
      'topic-a': { diagram: SAMPLE_DIAGRAM, codeSnippets: SAMPLE_SNIPPETS },
      'topic-b': { diagram: SAMPLE_DIAGRAM },
    }
    const text = serializeGeneratedRegistry(entries)
    assert.ok(text.includes('GENERATED FILE — do not hand-edit'))
    assert.ok(text.includes('export const PREP_ILLUSTRATIONS_GENERATED'))
    const parsed = parseSerializedText(text)
    assert.deepEqual(parsed, entries)
  })

  it('serializes an empty registry as `{}`-compatible JSON', () => {
    const text = serializeGeneratedRegistry({})
    assert.deepEqual(parseSerializedText(text), {})
  })

  it('preserves diagrams containing SVG angle brackets and quotes', () => {
    const entries = {
      'topic-c': {
        diagram: {
          ...SAMPLE_DIAGRAM,
          svg: '<svg viewBox="0 0 10 10"><text x="0" y="10">A &lt;B&gt; &amp; "C"</text></svg>',
        },
      },
    }
    const text = serializeGeneratedRegistry(entries)
    const parsed = parseSerializedText(text)
    assert.equal(parsed['topic-c'].diagram.svg, entries['topic-c'].diagram.svg)
  })
})

// ── assertRegistryShape ──────────────────────────────────────────────────────

describe('assertRegistryShape', () => {
  it('accepts the empty committed shape', () => {
    assert.doesNotThrow(() => assertRegistryShape({}))
  })

  it('accepts a registry with known fields', () => {
    assert.doesNotThrow(() =>
      assertRegistryShape({ 't1': { diagram: SAMPLE_DIAGRAM, codeSnippets: SAMPLE_SNIPPETS } }),
    )
  })

  it('rejects unknown fields', () => {
    assert.throws(
      () =>
        assertRegistryShape({ 't1': { diagram: SAMPLE_DIAGRAM, extra: 1 } as any }),
      /unknown field "extra"/,
    )
  })

  it('rejects a diagram without an SVG', () => {
    assert.throws(
      () =>
        assertRegistryShape({ 't1': { diagram: { ...SAMPLE_DIAGRAM, svg: '' } } }),
      /without an SVG/,
    )
  })

  it('rejects codeSnippets that are not an array', () => {
    assert.throws(
      () =>
        assertRegistryShape({ 't1': { codeSnippets: 'nope' } as any }),
      /not an array/,
    )
  })

  it('rejects non-object entries and a non-object registry', () => {
    assert.throws(() => assertRegistryShape('nope' as any), /plain object/)
    assert.throws(() => assertRegistryShape({ 't1': 42 } as any), /must be an object/)
  })
})

// ── attachGeneratedArtifacts ────────────────────────────────────────────────

describe('attachGeneratedArtifacts', () => {
  const base = {
    id: 't1',
    subjectId: 's1',
    title: 'T',
    order: 1,
    difficulty: 'core',
    tier: 'free',
    status: 'published',
    generatedBy: 'curator',
    contentVersion: 1,
    featuredQuestionIds: [],
  } as any

  it('adds only the artifact fields; content fields are preserved as-is', () => {
    const merged = attachGeneratedArtifacts(base, {
      diagram: SAMPLE_DIAGRAM,
      codeSnippets: SAMPLE_SNIPPETS,
    })
    assert.equal(merged.diagram, SAMPLE_DIAGRAM)
    assert.equal(merged.codeSnippets, SAMPLE_SNIPPETS)
    assert.equal(merged.id, 't1')
    assert.equal(merged.title, 'T')
    assert.equal(merged.contentVersion, 1)
    assert.equal(merged.status, 'published')
    assert.deepEqual(merged.features, undefined)
  })

  it('leaves the topic untouched when there are no artifacts', () => {
    const merged = attachGeneratedArtifacts(base, undefined)
    assert.equal(merged, base)
  })

  it('leaves the topic untouched when the entry has neither field', () => {
    const merged = attachGeneratedArtifacts(base, {})
    assert.equal(merged, base)
  })

  it('does not mutate the input topic', () => {
    const input = { ...base }
    const merged = attachGeneratedArtifacts(input, { diagram: SAMPLE_DIAGRAM })
    assert.equal(input.diagram, undefined)
    assert.notEqual(merged, input)
  })

  it('skips empty codeSnippets arrays without touching the topic', () => {
    const merged = attachGeneratedArtifacts(base, { codeSnippets: [] })
    assert.equal(merged.codeSnippets, undefined)
  })
})

// ── The committed registry ───────────────────────────────────────────────────

describe('committed registry', () => {
  it('imports cleanly and passes shape validation', () => {
    assert.doesNotThrow(() => assertRegistryShape(PREP_ILLUSTRATIONS_GENERATED))
  })

  it('round-trips through the serializer byte-for-byte', () => {
    const entries = { ...PREP_ILLUSTRATIONS_GENERATED }
    assert.deepEqual(parseSerializedText(serializeGeneratedRegistry(entries)), entries)
  })
})

// ── Seed builder integration ─────────────────────────────────────────────────

describe('buildCseCatalog with the committed registry', () => {
  it('every CSE topic payload stays free of diagram/codeSnippets until the generator writes one', async () => {
    const { CSE_COURSE_SEEDS } = await import('../src/data/cseSeedData.ts')
    const catalog = buildCseCatalog(CSE_COURSE_SEEDS)
    const subjects = Object.values(catalog.topics).flat()
    assert.ok(subjects.length > 0, 'expected topics')
    for (const topic of subjects) {
      assert.equal(topic.diagram, undefined, `topic ${topic.id} unexpectedly carries a diagram`)
      assert.equal(topic.codeSnippets, undefined, `topic ${topic.id} unexpectedly carries codeSnippets`)
    }
  })
})
