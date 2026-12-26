// functions/test/prepIllustrationsGenerated.test.ts
//
// Decision-table unit tests for the committed-seed-side illustration registry:
// 1. File serialization (the exact bytes the generator script writes).
// 2. Registry shape validation (defence-in-depth on the committed file).
// 3. attachGeneratedArtifacts — the seed-builder merge (the ONLY touch point
//    the artifacts have on the seed payloads).
// 4. The committed registry itself — imports cleanly, and every entry carries
//    an SVG diagram (the 36 newly seeded/re-authored courses are diagram-only;
//    the retained Sem-1 C and Sem-2 Python courses carry diagrams + snippets;
//    Sem8 carries neither).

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
  // The 2026 candidate seed is the deployed content. The retained Sem-1 C
  // (10 topics, BCSE104/BCSEL107) and Sem-2 Python (5 topics, BPYT205) courses
  // are hand-authored and committed with diagrams + snippets; the 36 newly
  // authored/re-seeded courses (5 Sem-1 + 6 Sem-2 + 25 Sem3-7, 5 modules each)
  // carry diagram-only seeds; Sem8 is untouched and carries neither.
  const AUTHORED_C_TOPIC_IDS = [
    'cse2026-bcse104-m1', 'cse2026-bcse104-m2', 'cse2026-bcse104-m3', 'cse2026-bcse104-m4', 'cse2026-bcse104-m5',
    'cse2026-bcsel107-m1', 'cse2026-bcsel107-m2', 'cse2026-bcsel107-m3', 'cse2026-bcsel107-m4', 'cse2026-bcsel107-m5',
  ]
  const AUTHORED_PYTHON_TOPIC_IDS = [
    'cse2026-bpy205-m1', 'cse2026-bpy205-m2', 'cse2026-bpy205-m3', 'cse2026-bpy205-m4', 'cse2026-bpy205-m5',
  ]
  const AUTHORED_TOPIC_IDS = [...AUTHORED_C_TOPIC_IDS, ...AUTHORED_PYTHON_TOPIC_IDS]
  const DIAGRAM_ONLY_COURSE_IDS = new Set([
    'cse2026-bmat101', 'cse2026-bphy102', 'cse2026-bece103', 'cse2026-beng105', 'cse2026-bphyl106',
    'cse2026-bmat201', 'cse2026-bche202', 'cse2026-bmec203', 'cse2026-bcad204', 'cse2026-bchel206', 'cse2026-bwrkl207',
    'cse2026-bcse301', 'cse2026-bcse302', 'cse2026-bcse303', 'cse2026-bcse304', 'cse2026-bcse305',
    'cse2026-bcse401', 'cse2026-bcse402', 'cse2026-bcse403', 'cse2026-bcse404', 'cse2026-bcse405',
    'cse2026-bcse501', 'cse2026-bcse502', 'cse2026-bcse503', 'cse2026-bcse504', 'cse2026-bcse505',
    'cse2026-bcse601', 'cse2026-bcse602', 'cse2026-bcse603', 'cse2026-bcse604', 'cse2026-bcsei605',
    'cse2026-bcse701', 'cse2026-bcse702', 'cse2026-bcse703', 'cse2026-bcse704', 'cse2026-bcse705',
  ])

  it('Sem1 + Sem2 topics carry the committed diagrams; newly seeded topics carry diagrams', async () => {
    const { CSE_COURSE_SEEDS } = await import('../src/data/cseSeedData.ts')
    const catalog = buildCseCatalog(CSE_COURSE_SEEDS)
    const subjects = Object.values(catalog.topics).flat()
    assert.ok(subjects.length > 0, 'expected topics')
    const byId = new Map(subjects.map((t) => [t.id, t]))
    for (const topicId of AUTHORED_C_TOPIC_IDS) {
      const topic = byId.get(topicId)
      assert.ok(topic, `Sem1 topic ${topicId} missing from catalog`)
      assert.ok(topic.diagram?.svg, `Sem1 topic ${topicId} is missing its diagram`)
      assert.ok((topic.codeSnippets || []).length >= 1, `Sem1 topic ${topicId} is missing codeSnippets`)
      for (const snippet of topic.codeSnippets || []) {
        assert.equal(snippet.language, 'c')
        assert.ok(snippet.code.length >= 10, `snippet ${snippet.id} too short`)
      }
    }
    for (const topicId of AUTHORED_PYTHON_TOPIC_IDS) {
      const topic = byId.get(topicId)
      assert.ok(topic, `Sem2 topic ${topicId} missing from catalog`)
      assert.ok(topic.diagram?.svg, `Sem2 topic ${topicId} is missing its diagram`)
      assert.ok((topic.codeSnippets || []).length >= 1, `Sem2 topic ${topicId} is missing codeSnippets`)
      for (const snippet of topic.codeSnippets || []) {
        assert.equal(snippet.language, 'python')
        assert.ok(snippet.code.length >= 10, `snippet ${snippet.id} too short`)
      }
    }
    for (const topic of subjects) {
      if (AUTHORED_TOPIC_IDS.includes(topic.id)) continue
      const subjectPart = topic.id.replace(/-m[0-9]+$/, '')
      if (DIAGRAM_ONLY_COURSE_IDS.has(subjectPart)) {
        assert.ok(topic.diagram?.svg, `topic ${topic.id} is missing its diagram`)
        assert.equal(topic.codeSnippets, undefined, `topic ${topic.id} unexpectedly carries codeSnippets`)
      } else {
        assert.equal(topic.diagram, undefined, `topic ${topic.id} unexpectedly carries a diagram`)
        assert.equal(topic.codeSnippets, undefined, `topic ${topic.id} unexpectedly carries codeSnippets`)
      }
    }
  })

  it('every newly seeded topic carries its authored diagram', async () => {
    const { CSE_COURSE_SEEDS } = await import('../src/data/cseSeedData.ts')
    const catalog = buildCseCatalog(CSE_COURSE_SEEDS)
    const subjects = Object.values(catalog.topics).flat()
    const byId = new Map(subjects.map((t) => [t.id, t]))
    for (const courseId of DIAGRAM_ONLY_COURSE_IDS) {
      const course = CSE_COURSE_SEEDS.find((c) => c.id === courseId)
      assert.ok(course, `course ${courseId} missing`)
      for (const module of course.modules) {
        const topic = byId.get(module.id)
        assert.ok(topic, `topic ${module.id} missing from catalog`)
        assert.ok(topic.diagram?.svg, `topic ${module.id} missing diagram`)
        assert.equal(topic.diagram.id, `diagram-${module.id}`)
        assert.equal(topic.codeSnippets, undefined, `topic ${module.id} unexpectedly carries codeSnippets`)
      }
    }
  })
})
