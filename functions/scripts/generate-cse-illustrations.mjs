#!/usr/bin/env node
/**
 * Generate CSE seed illustrations (SVG diagrams + C code snippets) and write
 * them into the committed seed-side registry:
 *
 *   functions/src/data/prepIllustrationsGenerated.ts
 *
 * The committed file is merged into the CSE seed payloads by
 * engineeringSeedHelpers.ts when the catalog is built (see /seed-all). The
 * script never touches Firestore and never publishes anything — it only
 * produces and rewrites the committed artifact file.
 *
 * Why committed artifacts instead of publish-time generation:
 *   - The whole catalogue is generated ONCE, offline, against the committed
 *     seed data — not on every publish click.
 *   - Existing content is kept as-is: only the `diagram` and `codeSnippets`
 *     fields are added to a topic; explanation / formulas / tricks / solve
 *     method / subtopics are untouched.
 *   - The generated file is inert at runtime — it is merged into the seed
 *     payloads at build time, so the artifacts travel with the content.
 *
 * Code snippets are CSE/BCA-only (see CODE_SNIPPET_LANGUAGES); diagrams are
 * program-agnostic. The `cse` program is wired today.
 *
 * Usage (from repo root):
 *   node --import tsx functions/scripts/generate-cse-illustrations.mjs
 *     # dry run — print the plan, no AI calls, no writes
 *   node --import tsx functions/scripts/generate-cse-illustrations.mjs --write
 *     # generate + write the committed file
 *   node --import tsx functions/scripts/generate-cse-illustrations.mjs --write --force
 *     # regenerate topics that already carry artifacts
 *   node --import tsx functions/scripts/generate-cse-illustrations.mjs --write --limit 5
 *     # cap this run at N topics (seed order)
 *   node --import tsx functions/scripts/generate-cse-illustrations.mjs --write --topics id1,id2
 *     # restrict to specific topic ids
 *
 * Costs: one Gemini fast-tier call for the diagram + one for the snippets per
 * topic (~210 calls for the full CSE catalogue). Run in batches.
 *
 * Credentials (write path only): GEMINI_API_KEY (fast tier), or OPENAI_API_KEY
 * / DEEPSEEK_API_KEY as fallback. In any environment with none of these set,
 * the write path refuses to run.
 */
import { writeFileSync, renameSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { serializeGeneratedRegistry, assertRegistryShape } from '../src/data/generatedArtifactsFormat.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const GENERATED_PATH = resolve(ROOT, 'functions', 'src', 'data', 'prepIllustrationsGenerated.ts')

// ── Args ─────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2)
const write = args.includes('--write')
const force = args.includes('--force')
const programValue =
  args.find((a) => a.startsWith('--program='))?.slice('--program='.length)
  ?? (args.includes('--program') ? args[args.indexOf('--program') + 1] : 'cse')
const topicsValue =
  args.find((a) => a.startsWith('--topics='))?.slice('--topics='.length)
  ?? (args.includes('--topics') ? args[args.indexOf('--topics') + 1] : undefined)
const limitValue =
  args.find((a) => a.startsWith('--limit='))?.slice('--limit='.length)
  ?? (args.includes('--limit') ? args[args.indexOf('--limit') + 1] : undefined)

const TOPICS = topicsValue ? new Set(topicsValue.split(',').map((s) => s.trim()).filter(Boolean)) : null
const LIMIT = limitValue ? Number(limitValue) : null

const PROGRAMS_WIRED = ['cse']
if (!PROGRAMS_WIRED.includes(programValue)) {
  console.error(`Unsupported program "${programValue}". Wired programs: ${PROGRAMS_WIRED.join(', ')}`)
  process.exit(1)
}
if (LIMIT !== null && (!Number.isInteger(LIMIT) || LIMIT < 1)) {
  console.error(`Invalid --limit "${limitValue}" — expected a positive integer.`)
  process.exit(1)
}

// ── Load the seed catalog (pure TS, no AI keys needed) ──────────────────────
const { CSE_COURSE_SEEDS } = await import(resolve(ROOT, 'functions', 'src', 'data', 'cseSeedData.ts'))
const { generatePrepDiagramArtifact, generatePrepCodeSnippetsArtifact, codeSnippetLanguageForProgram } =
  await import(resolve(ROOT, 'functions', 'src', 'ai', 'prepIllustrations.ts'))

const language = codeSnippetLanguageForProgram(programValue)

// ── Build the per-topic work list ───────────────────────────────────────────
const work = []
for (const course of CSE_COURSE_SEEDS) {
  course.modules.forEach((module, index) => {
    work.push({
      program: programValue,
      id: module.id,
      subjectId: course.id,
      subjectName: course.name,
      moduleName: `Module ${index + 1}: ${module.title}`,
      topicTitle: module.title,
      subtopicTitles: (module.subtopics || []).map(([title]) => title),
    })
  })
}

let targets = work
if (TOPICS) {
  targets = targets.filter((t) => TOPICS.has(t.id))
  const missing = [...TOPICS].filter((id) => !work.some((t) => t.id === id))
  if (missing.length) {
    console.error(`--topics ids not found in the seeded CSE catalog: ${missing.join(', ')}`)
    process.exit(1)
  }
}
if (LIMIT !== null) targets = targets.slice(0, LIMIT)

// ── Read the committed registry (start fresh when absent) ───────────────────
let existing = {}
let mod = null
try {
  mod = await import(GENERATED_PATH)
} catch (err) {
  if (!String(err?.code || '').includes('MODULE_NOT_FOUND') && !String(err?.message || '').includes('Cannot find')) {
    console.error(`Committed registry failed to load: ${err?.message || err}`)
    process.exit(1)
  }
}
if (mod) {
  existing = mod.PREP_ILLUSTRATIONS_GENERATED || {}
  try {
    assertRegistryShape(existing)
  } catch (err) {
    console.error(`Committed registry failed shape check: ${err?.message || err}`)
    process.exit(1)
  }
}

const complete = (t) => !!(existing[t.id]?.diagram && (existing[t.id]?.codeSnippets || []).length)
const toGenerate = targets.filter((t) => force || !complete(t))
const kept = targets.filter((t) => !force && complete(t))

// ── Dry run ──────────────────────────────────────────────────────────────────
if (!write) {
  console.log('CSE illustration generation — dry run')
  console.log(`  catalog topics:        ${work.length} (${CSE_COURSE_SEEDS.length} courses)`)
  console.log(`  targeted by this run:  ${targets.length}${TOPICS ? ` (${TOPICS.size} explicit id(s))` : ''}${LIMIT ? ` (limit ${LIMIT})` : ''}`)
  console.log(`  to generate:           ${toGenerate.length}`)
  console.log(`  already present:       ${kept.length} (skipped — pass --force to regenerate)`)
  console.log(`  snippet language:      ${language || '(none — diagram only)'}`)
  console.log(`  registry file:         ${GENERATED_PATH}`)
  console.log('')
  console.log('Dry run — no AI calls were made and no file was written. Pass --write to generate.')
  if (toGenerate.length) {
    console.log('First 5 topics to generate:')
    for (const t of toGenerate.slice(0, 5)) console.log(`  - ${t.id}  (${t.subjectName} / ${t.moduleName})`)
    if (toGenerate.length > 5) console.log(`  … and ${toGenerate.length - 5} more`)
  }
  process.exit(0)
}

// ── Write path pre-flight ───────────────────────────────────────────────────
const hasGemini = !!(process.env.GEMINI_API_KEY || '')
const hasOpenAI = !!(process.env.OPENAI_API_KEY || '')
const hasDeepseek = !!(process.env.DEEPSEEK_API_KEY || '')
if (!hasGemini && !hasOpenAI && !hasDeepseek) {
  console.error('No AI provider configured. Set GEMINI_API_KEY, OPENAI_API_KEY or DEEPSEEK_API_KEY.')
  process.exit(1)
}
if (!toGenerate.length) {
  console.log('Nothing to generate (pass --force to regenerate existing artifacts).')
  process.exit(0)
}

// ── Generate ─────────────────────────────────────────────────────────────────
// A failure for one topic never destroys a committed artifact: the previous
// entry is preserved unless this run replaces it.
const updated = { ...existing }
let ok = 0
let failed = 0
let preserved = 0
const failures = []

for (const [index, target] of toGenerate.entries()) {
  const ctx = {
    program: target.program,
    programLabel: 'CSE',
    subjectName: target.subjectName,
    moduleName: target.moduleName,
    topicTitle: target.topicTitle,
    subtopicTitles: target.subtopicTitles,
    contentVersion: 1,
  }
  const prefix = `[${index + 1}/${toGenerate.length}] ${target.id}`
  const prev = existing[target.id] || {}

  let diagram = null
  try {
    const result = await generatePrepDiagramArtifact(ctx)
    if (result) diagram = result.diagram
  } catch (err) {
    console.warn(`${prefix}  diagram: failed — ${err?.message || err}`)
  }

  let snippets = null
  if (language) {
    try {
      const result = await generatePrepCodeSnippetsArtifact({ ...ctx, language })
      if (result) snippets = result.snippets
    } catch (err) {
      console.warn(`${prefix}  snippets: failed — ${err?.message || err}`)
    }
  }

  const mergedDiagram = diagram || prev.diagram || null
  const mergedSnippets = snippets || prev.codeSnippets || null
  if (diagram || snippets) {
    ok += 1
    updated[target.id] = {
      ...(mergedDiagram ? { diagram: mergedDiagram } : {}),
      ...(mergedSnippets ? { codeSnippets: mergedSnippets } : {}),
    }
    console.log(`${prefix}  done (diagram ${diagram ? 'ok' : 'FAILED'}, snippets ${snippets ? 'ok' : 'FAILED'})`)
  } else if (mergedDiagram || mergedSnippets) {
    // Nothing newly generated, but previously committed artifacts survive.
    preserved += 1
    updated[target.id] = {
      ...(mergedDiagram ? { diagram: mergedDiagram } : {}),
      ...(mergedSnippets ? { codeSnippets: mergedSnippets } : {}),
    }
    console.log(`${prefix}  kept existing artifacts (regeneration failed)`)
  } else {
    failed += 1
    failures.push(target.id)
    console.log(`${prefix}  FAILED — no usable artifact`)
  }
}

// ── Serialize + write atomically ─────────────────────────────────────────────
assertRegistryShape(updated)
const fileText = serializeGeneratedRegistry(updated)
const tmp = `${GENERATED_PATH}.tmp`
writeFileSync(tmp, fileText)
renameSync(tmp, GENERATED_PATH)

// ── Summary ──────────────────────────────────────────────────────────────────
console.log('')
console.log(`Summary: ${ok} topic(s) newly generated, ${preserved} preserved, ${failed} failed, ${kept.length} untouched (existing artifacts).`)
if (failures.length) {
  console.error(`Failed topics: ${failures.join(', ')}`)
  process.exit(1)
}
console.log(`Wrote ${GENERATED_PATH}`)
