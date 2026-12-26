// functions/src/ai/prepIllustrations.ts
//
// Visual + code-snippet generation for Prep topics (CSE and other computing
// streams). Two AI-generated artifacts per topic:
//
//   1. A self-contained SVG diagram (vector schematic, e.g. concept maps, flow
//      charts, layered stacks) rendered at the top of the topic's Explanation
//      section.
//   2. 1-3 idiomatic code snippets (C for CSE/BCA) rendered in their own section.
//
// Design rules (same contract as the rest of the AI pipeline — see contentEngine):
//   - Cache keys are content-addressing only (program | subject | module | topic |
//     contentVersion). No student id, no college. A stale key is impossible:
//     content edits bump the topic's contentVersion, which is part of the key.
//   - SVG is sanitized with a strict allowlist parser — a model emitting a hostile
//     or malformed SVG degrades to "no diagram", never to injected markup.
//   - A generation failure leaves the topic renderable with the existing text
//     sections; it never throws into the caller's publish flow.

import { generateContentWithCache } from './contentEngine'
import { geminiClient, openaiClient, deepseekClient } from '../config/aiProviders'
import { generateWithGeminiFallback, readGeminiUsage } from '../config/aiModels'
import type { PrepCodeSnippet, PrepDiagram } from '../prepShared'

export interface IllustrationContext {
  program: string
  programLabel?: string
  subjectName: string
  subjectStream?: string
  moduleName?: string
  topicTitle: string
  subtopicTitles?: string[]
  contentVersion?: number | null
}

// ── Prompt builders ────────────────────────────────────────────────────────

const MAX_SUBTOPICS_IN_PROMPT = 8

/** Deliberately strict: the response must be pure SVG, no fences, no prose. */
export function buildPrepDiagramPrompt(opts: IllustrationContext): string {
  const subtopicLine = (opts.subtopicTitles || []).slice(0, MAX_SUBTOPICS_IN_PROMPT).join('; ')
  return [
    'You are an expert technical illustrator for engineering/computing university students (VTU 2022 CSE scheme).',
    '',
    `Create ONE self-contained SVG schematic diagram that explains this concept clearly for a student:`,
    `- Program: ${opts.program?.toUpperCase() || 'CSE'} (${opts.programLabel || opts.program || 'computing'})`,
    `- Subject: "${opts.subjectName}"`,
    `- Module: "${opts.moduleName || '(none)'}"`,
    `- Topic: "${opts.topicTitle}"`,
    subtopicLine ? `- Sub-topics to hint at: ${subtopicLine}` : '',
    '',
    'Requirements for the SVG:',
    '- Return ONLY raw SVG markup starting with <svg and ending with </svg>. No code fences, no prose, no commentary.',
    '- The SVG must be fully self-contained: no <image>, no <a>, no scripts, no external links or fonts.',
    '- viewBox="0 0 720 420". Use font-family="system-ui, sans-serif" on text.',
    '- One clear schematic: boxes/nodes/layers connected by lines or arrows that map the concept. Use teal (#0d9488), slate (#334155), indigo (#4f46e5) and amber (#d97706) accents.',
    '- Keep it readable: 4-9 labelled nodes, short plain-language labels (2-5 words per node), generous spacing.',
    '- Do NOT include a diagram title as an image — start the schematic directly.',
  ].filter((l) => l !== '').join('\n')
}

/** Snippet generator prompt. Language is program-specific (cse/bca → C). */
export function buildPrepCodeSnippetPrompt(opts: IllustrationContext & { language: string }): string {
  const subtopicLine = (opts.subtopicTitles || []).slice(0, MAX_SUBTOPICS_IN_PROMPT).join('; ')
  return [
    'You are an expert C programmer and educator writing reference example code for CSE university students (VTU 2022 CSE scheme).',
    '',
    `Concept:`,
    `- Program: ${opts.program?.toUpperCase() || 'CSE'} (${opts.programLabel || opts.program || 'computing'})`,
    `- Subject: "${opts.subjectName}"`,
    `- Module: "${opts.moduleName || '(none)'}"`,
    `- Topic: "${opts.topicTitle}"`,
    subtopicLine ? `- Sub-topics to demonstrate: ${subtopicLine}` : '',
    '',
    `Write 1-3 small, correct, idiomatic ${opts.language} examples that demonstrate the essential idea of this topic on a desktop ${opts.language} toolchain.`,
    'Each snippet:',
    `- "title": a short (≤ 60 character) name of what the snippet shows`,
    `- "code": 5-30 lines, compiles cleanly, uses only the ${opts.language} standard library, prints its own output as comments at the bottom`,
    `- must be in ${opts.language} — no other languages, no scripts, no external libraries, no network access`,
    '',
    'Return ONLY a valid JSON object with NO markdown code fences and NO commentary:',
    '{ "snippets": [ { "title": "...", "language": "' + opts.language + '", "code": "..." } ] }',
  ].filter((l) => l !== '').join('\n')
}

// ── SVG extraction & sanitization (pure, unit-tested) ───────────────────────

const SVG_BLOCK_RE = /<svg[\s\S]*?<\/svg>/i

/** Extract the <svg>…</svg> block from a model response (or return null). */
export function extractSvgMarkup(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null
  const match = raw.match(SVG_BLOCK_RE)
  return match ? match[0] : null
}

// Strict allowlist. Anything else is dropped; the whole response is rejected if
// the structure does not parse. This is what makes injecting the result into
// innerHTML safe.
/** Lowercased tag name → the exact case to emit. Anything absent → reject. */
const CANONICAL_TAG: Record<string, string> = {
  svg: 'svg', g: 'g', defs: 'defs', clippath: 'clipPath', lineargradient: 'linearGradient',
  radialgradient: 'radialGradient', stop: 'stop', marker: 'marker', rect: 'rect', circle: 'circle',
  ellipse: 'ellipse', line: 'line', path: 'path', polygon: 'polygon', polyline: 'polyline',
  text: 'text', tspan: 'tspan', title: 'title', desc: 'desc',
}

const TAG_ATTR_ALLOWLIST: Record<string, Set<string>> = {
  svg: new Set(['viewbox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'opacity']),
  g: new Set(['id', 'transform', 'fill', 'stroke', 'stroke-width', 'opacity', 'clip-path']),
  defs: new Set([]),
  clipPath: new Set(['id']),
  linearGradient: new Set(['id', 'x1', 'y1', 'x2', 'y2', 'gradientunits', 'spreadmethod', 'gradienttransform']),
  radialGradient: new Set(['id', 'cx', 'cy', 'r', 'fx', 'fy', 'gradientunits', 'spreadmethod', 'gradienttransform']),
  stop: new Set(['offset', 'stop-color', 'stop-opacity']),
  marker: new Set(['id', 'markerwidth', 'markerheight', 'refx', 'refy', 'orient', 'markerunits', 'viewbox']),
  rect: new Set(['id', 'x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity']),
  circle: new Set(['id', 'cx', 'cy', 'r', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity']),
  ellipse: new Set(['id', 'cx', 'cy', 'rx', 'ry', 'fill', 'stroke', 'stroke-width', 'opacity']),
  line: new Set(['id', 'x1', 'y1', 'x2', 'y2', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity']),
  path: new Set(['id', 'd', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity']),
  polygon: new Set(['id', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity']),
  polyline: new Set(['id', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity']),
  text: new Set(['id', 'x', 'y', 'dx', 'dy', 'fill', 'stroke', 'stroke-width', 'font-size', 'font-weight', 'font-style', 'font-family', 'text-anchor', 'dominant-baseline', 'opacity']),
  tspan: new Set(['id', 'x', 'y', 'dx', 'dy', 'fill', 'stroke', 'stroke-width', 'font-size', 'font-weight', 'font-style', 'font-family', 'text-anchor', 'dominant-baseline', 'opacity']),
  title: new Set(['id']),
  desc: new Set(['id']),
}

/**
 * Canonical SVG attribute casing — attribute names are ALLOWLISTED lowercase
 * in the parser but EMITTED with their official SVG camelCase casing.
 */
const CANONICAL_ATTR: Record<string, string> = {
  viewbox: 'viewBox',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
  spreadmethod: 'spreadMethod',
  markerwidth: 'markerWidth',
  markerheight: 'markerHeight',
  markerunits: 'markerUnits',
  refx: 'refX',
  refy: 'refY',
}

const SAFE_VALUE_RE = /^[0-9a-zA-Z \t.,%+*/~#:()_\-[\]]*$/

function isSafeAttrValue(value: string): boolean {
  if (typeof value !== 'string' || value.length === 0 || value.length > 300) return false
  if (!SAFE_VALUE_RE.test(value)) return false
  if (/(javascript|vbscript|data:|expression\s*\()/i.test(value)) return false
  const urls = value.match(/url\s*\([^)]*\)/gi)
  if (urls) {
    // Only internal fragment references are allowed: url(#id)
    const ok = urls.every((u) => /^url\(\s*['"]?#[A-Za-z0-9_-]+['"]?\s*\)$/.test(u.replace(/\s+/g, '')))
    if (!ok) return false
  }
  return true
}

/** Attribute name + escaped value; null when the name or value is unsafe. */
function serializeAttr(name: string, value: string): string | null {
  if (!isSafeAttrValue(value)) return null
  return `${name}="${value.replace(/"/g, '&quot;')}"`
}

function escapeText(text: string): string {
  // Keep valid existing entities (&lt; etc.) — they were already written as
  // safe text. Only neutralize RAW angle brackets (markup injection).
  return text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

interface TagToken {
  type: 'open' | 'close' | 'selfclose'
  tag: string
  attrs: Array<[string, string]>
}
type Token = TagToken | { type: 'text'; text: string }

const TAG_TOKEN_RE = /<(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)\s*>/g
const ATTR_RE = /([a-zA-Z:][a-zA-Z0-9:._-]*)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g

function parseTagAttrs(raw: string): Array<[string, string]> {
  const attrs: Array<[string, string]> = []
  const re = new RegExp(ATTR_RE.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].toLowerCase()
    const value = m[3] ?? m[4] ?? m[5] ?? ''
    if (name && value !== undefined) attrs.push([name, value])
  }
  return attrs
}

const MAX_NODES = 150
const MAX_TEXT_CHARS = 4_000
const MAX_DEPTH = 8
const MAX_OUTPUT_CHARS = 40_000
const ROOT_TAG = 'svg'

/**
 * Validate and re-emit an SVG with a strict allowlist. Returns null when the
 * input is unrecoverable. Structure walking, not regex guesswork: unknown or
 * hostile tags, unsafe attributes, unbalanced nesting and stray text outside
 * the root are all rejected at the source so the result is safe to inject as
 * innerHTML.
 */
export function sanitizeDiagramSvg(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null
  const svg = extractSvgMarkup(raw)
  if (!svg || svg.length > 60_000) return null

  const tokens: Token[] = []
  let lastIndex = 0
  TAG_TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TAG_TOKEN_RE.exec(svg)) !== null) {
    const between = svg.slice(lastIndex, match.index)
    if (between.trim()) tokens.push({ type: 'text', text: between })
    const isClose = Boolean(match[1])
    const tag = match[2].toLowerCase()
    const rawAttrs = match[3] || ''
    const selfClosing = Boolean(match[4])
    if (isClose) {
      tokens.push({ type: 'close', tag, attrs: [] })
    } else {
      tokens.push({ type: selfClosing ? 'selfclose' : 'open', tag, attrs: parseTagAttrs(rawAttrs) })
    }
    lastIndex = match.index + match[0].length
  }
  if (lastIndex < svg.length) {
    const tail = svg.slice(lastIndex)
    if (tail.trim()) tokens.push({ type: 'text', text: tail })
  }
  if (tokens.length === 0) return null

  let out = ''
  const stack: string[] = []
  let nodeCount = 0
  let textChars = 0
  let rootSeen = false

  for (const token of tokens) {
    if (token.type === 'text') {
      if (!stack.length) return null
      const text = token.text.trim()
      if (!text) continue
      textChars += text.length
      if (textChars > MAX_TEXT_CHARS) return null
      out += escapeText(token.text)
      continue
    }

    const tag = CANONICAL_TAG[token.tag]
    if (!tag) return null

    if (token.type === 'close') {
      const top = stack.pop()
      if (top !== tag) return null
      out += `</${tag}>`
      continue
    }

    if (tag === ROOT_TAG) {
      if (rootSeen || stack.length > 0) return null // nested or second root
      const attrString = serializeTagAttrs('svg', token.attrs)
      if (attrString === null) return null
      if (!/viewBox=/.test(attrString)) return null // viewBox is required
      rootSeen = true
      out += `<svg${attrString}>`
      if (token.type !== 'selfclose') stack.push(ROOT_TAG)
      else return null // an <svg/> with no children is not a usable diagram
      continue
    }
    if (stack.length >= MAX_DEPTH) return null
    nodeCount += 1
    if (nodeCount > MAX_NODES) return null

    const attrString = serializeTagAttrs(tag, token.attrs)
    if (attrString === null) return null

    if (token.type === 'selfclose') {
      out += `<${tag}${attrString} />`
      continue
    }
    out += `<${tag}${attrString}>`
    stack.push(tag)
  }

  if (!rootSeen || stack.length > 0) return null
  if (nodeCount < 2) return null
  if (out.length > MAX_OUTPUT_CHARS) return null
  return out
}

/** Build the attribute string for a tag, dropping unknown names, rejecting unsafe values. */
function serializeTagAttrs(tag: string, attrs: Array<[string, string]>): string | null {
  const allowlist = TAG_ATTR_ALLOWLIST[tag]
  if (!allowlist) return null
  const out: string[] = []
  const seen = new Set<string>()
  for (const [rawName, value] of attrs) {
    const name = rawName.toLowerCase()
    if (!allowlist.has(name)) continue
    if (seen.has(name)) continue
    seen.add(name)
    const rendered = serializeAttr(CANONICAL_ATTR[name] ?? name, value)
    if (rendered === null) return null
    out.push(rendered)
  }
  return out.length ? ' ' + out.join(' ') : ''
}

// ── Code snippet parsing (pure, unit-tested) ─────────────────────────────────

const MAX_SNIPPETS = 3
const MAX_SNIPPET_CODE_CHARS = 3000
const MAX_SNIPPET_TITLE_CHARS = 120

/**
 * Parse and validate a model's snippet response. Returns null if the output is
 * unusable. Snippets are trimmed and re-numbered so the stored documents stay
 * consistent regardless of the order the model emits.
 */
export function parseCodeSnippets(raw: string, language: string, now: string): PrepCodeSnippet[] | null {
  if (!raw || typeof raw !== 'string') return null
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()

  // Try parsing the whole cleaned text first — this handles both the fenced
  // object form and a bare JSON array. Fall back to a brace-slice only when
  // the model wrapped the JSON in prose.
  let parsed: any
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    const jsonStart = cleaned.indexOf('{')
    const jsonEnd = cleaned.lastIndexOf('}')
    if (jsonStart === -1 || jsonEnd === -1 || jsonEnd <= jsonStart) return null
    try {
      parsed = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1))
    } catch {
      return null
    }
  }

  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.snippets) ? parsed.snippets : null
  if (!rawList || rawList.length === 0) return null

  const normLang = (language || 'c').toLowerCase().trim()
  const snippets: PrepCodeSnippet[] = []
  for (let i = 0; i < rawList.length && i < MAX_SNIPPETS; i++) {
    const entry = rawList[i]
    if (!entry || typeof entry !== 'object') continue
    const title = String(entry.title ?? '').trim().slice(0, MAX_SNIPPET_TITLE_CHARS)
    const code = String(entry.code ?? '').replace(/\r\n/g, '\n').trim()
    if (!title || !code || code.length < 10 || code.length > MAX_SNIPPET_CODE_CHARS) continue
    snippets.push({
      id: `snippet-${i + 1}`,
      title,
      language: normLang,
      code,
      model: '',
      promptVersion: '',
      generatedAt: now,
    })
  }
  return snippets.length > 0 ? snippets : null
}


// ── Provider cascade (shared with the AI draft pipeline) ────────────────────
//
// Gemini (fast tier, with model-id fallback) → DeepSeek → OpenAI. Mirrors the
// /content/draft pattern so an exhausted key fails loudly, not silently.
export async function generateAiText(opts: {
  prompt: string
  responseMimeType?: string
  temperature?: number
}): Promise<{ raw: string; model: string; tokensIn: number; tokensOut: number; thinkingTokens: number; cachedTokens: number }> {
  const gemini = geminiClient()
  if (gemini) {
    try {
      const generated = await generateWithGeminiFallback('fast', (modelId) => {
        const modelOpts: any = { model: modelId }
        if (opts.responseMimeType) modelOpts.generationConfig = { responseMimeType: opts.responseMimeType, temperature: opts.temperature ?? 0.4 }
        else if (opts.temperature !== undefined) modelOpts.generationConfig = { temperature: opts.temperature }
        return gemini.getGenerativeModel(modelOpts).generateContent(opts.prompt)
      })
      const usage = readGeminiUsage((generated.result.response as any).usageMetadata)
      const text = generated.result.response.text()
      if (!text) throw new Error('empty Gemini response')
      return { raw: text, model: generated.model, tokensIn: usage.tokensIn, tokensOut: usage.tokensOut, thinkingTokens: usage.thinkingTokens, cachedTokens: usage.cachedTokens }
    } catch (err) {
      console.warn('[Prep illustration] Gemini provider failed:', err)
    }
  }

  const client = deepseekClient() || openaiClient()
  if (!client) throw new Error('no provider produced a prep illustration')
  const isDeepseek = !!deepseekClient()
  const model = isDeepseek ? 'deepseek-chat' : 'gpt-4o-mini'
  const completion = await client.chat.completions.create({
    model,
    messages: [{ role: 'user', content: opts.prompt }],
    ...(opts.responseMimeType && opts.responseMimeType.includes('json') ? { response_format: { type: 'json_object' as const } } : {}),
    temperature: opts.temperature ?? 0.4,
  })
  const text = completion.choices[0]?.message?.content || ''
  if (!text) throw new Error('no provider produced a prep illustration')
  return {
    raw: text,
    model,
    tokensIn: Number(completion.usage?.prompt_tokens) || 0,
    tokensOut: Number(completion.usage?.completion_tokens) || 0,
    thinkingTokens: 0,
    cachedTokens: 0,
  }
}

/**
 * Generate a diagram SVG WITHOUT the cache (used by the committed-seed
 * generator script). Best-effort: returns null on any failure.
 */
export async function generatePrepDiagramArtifact(
  ctx: IllustrationContext,
): Promise<{ diagram: PrepDiagram; model: string; tokensIn: number; tokensOut: number } | null> {
  const prompt = buildPrepDiagramPrompt(ctx)
  const now = new Date().toISOString()
  try {
    const raw = await generateAiText({ prompt, temperature: 0.4 })
    const svg = sanitizeDiagramSvg(raw.raw)
    if (!svg) return null
    const diagram: PrepDiagram = {
      id: `diagram-${Date.now().toString(36)}`,
      title: ctx.topicTitle,
      caption: `Schematic overview of ${ctx.topicTitle}`,
      svg,
      model: raw.model,
      promptVersion: 'prep-diagram-v1',
      generatedAt: now,
      contentVersion: ctx.contentVersion ?? null,
    }
    return { diagram, model: raw.model, tokensIn: raw.tokensIn, tokensOut: raw.tokensOut }
  } catch (err) {
    console.warn('[Prep illustration] diagram generation failed:', (err as Error)?.message)
    return null
  }
}

/**
 * Generate code snippets WITHOUT the cache (used by the committed-seed
 * generator script). Best-effort: returns null on any failure.
 */
export async function generatePrepCodeSnippetsArtifact(
  ctx: IllustrationContext & { language?: string },
): Promise<{ snippets: PrepCodeSnippet[]; model: string; tokensIn: number; tokensOut: number } | null> {
  const language = (ctx.language || 'c').toLowerCase()
  const prompt = buildPrepCodeSnippetPrompt({ ...ctx, language })
  const now = new Date().toISOString()
  try {
    const raw = await generateAiText({ prompt, responseMimeType: 'application/json', temperature: 0.4 })
    const snippets = parseCodeSnippets(raw.raw, language, now)
    if (!snippets) return null
    return {
      snippets: snippets.map((s, i) => ({ ...s, id: `snippet-${i + 1}`, model: raw.model, promptVersion: 'prep-code-v1', generatedAt: now, contentVersion: ctx.contentVersion ?? null })),
      model: raw.model,
      tokensIn: raw.tokensIn,
      tokensOut: raw.tokensOut,
    }
  } catch (err) {
    console.warn('[Prep illustration] code-snippet generation failed:', (err as Error)?.message)
    return null
  }
}

// ── Cache-aware generation (thin wrappers over contentEngine) ───────────────

function cacheKey(ctx: IllustrationContext, kind: 'diagram' | 'code'): string {
  const parts = [
    ctx.program,
    ctx.subjectName,
    ctx.moduleName || '',
    ctx.topicTitle,
    String(ctx.contentVersion ?? 1),
  ]
  const key = parts.map((s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')).join('|')
  return kind === 'code' ? `${key}|lang:${(ctx as { language?: string }).language || 'c'}` : key
}

/**
 * Generate (or reuse cached) a diagram SVG for a topic. Best-effort: on any
 * failure returns null — callers must not throw into publish/save/bulk flows.
 */
export async function generatePrepDiagram(
  ctx: IllustrationContext,
): Promise<{ diagram: PrepDiagram; source: 'cache' | 'model' } | null> {
  const prompt = buildPrepDiagramPrompt(ctx)
  const now = new Date().toISOString()
  try {
    const result = await generateContentWithCache(
      {
        kind: 'prepDiagram',
        key: cacheKey(ctx, 'diagram'),
        tier: 'fast',
        prompt,
        temperature: 0.4,
        // A day-old copy is still the right starting point for a saved diagram;
        // the key includes contentVersion so edits always miss.
        maxAgeMs: 30 * 24 * 60 * 60 * 1000,
        parse: (raw) => {
          const svg = sanitizeDiagramSvg(raw)
          if (!svg) throw new Error('model did not return a usable SVG')
          return { svg }
        },
      },
      { generate: () => generateAiText({ prompt, temperature: 0.4 }) },
    )
    const stored = result.content as { svg: string }
    const diagram: PrepDiagram = {
      id: `diagram-${Date.now().toString(36)}`,
      title: ctx.topicTitle,
      caption: `Schematic overview of ${ctx.topicTitle}`,
      svg: stored.svg,
      model: result.model,
      promptVersion: result.promptVersion,
      generatedAt: now,
      contentVersion: ctx.contentVersion ?? null,
    }
    return { diagram, source: result.source }
  } catch (err) {
    console.warn('[Prep illustration] diagram generation failed:', (err as Error)?.message)
    return null
  }
}

/**
 * Generate (or reuse cached) code snippets for a computing program. Best-effort.
 */
export async function generatePrepCodeSnippets(
  ctx: IllustrationContext & { language?: string },
): Promise<{ snippets: PrepCodeSnippet[]; source: 'cache' | 'model' } | null> {
  const language = (ctx.language || 'c').toLowerCase()
  const prompt = buildPrepCodeSnippetPrompt({ ...ctx, language })
  const now = new Date().toISOString()
  try {
    const result = await generateContentWithCache(
      {
        kind: 'prepCode',
        key: cacheKey(ctx, 'code'),
        tier: 'fast',
        prompt,
        responseMimeType: 'application/json',
        temperature: 0.4,
        maxAgeMs: 30 * 24 * 60 * 60 * 1000,
        parse: (raw) => {
          const snippets = parseCodeSnippets(raw, language, now)
          if (!snippets) throw new Error('model did not return usable code snippets')
          return snippets
        },
      },
      { generate: () => generateAiText({ prompt, responseMimeType: 'application/json', temperature: 0.4 }) },
    )
    const snippets = (result.content as PrepCodeSnippet[]).map((s, i) => ({
      ...s,
      id: `snippet-${i + 1}`,
      model: result.model,
      promptVersion: result.promptVersion,
      generatedAt: now,
      contentVersion: ctx.contentVersion ?? null,
    }))
    return { snippets, source: result.source }
  } catch (err) {
    console.warn('[Prep illustration] code-snippet generation failed:', (err as Error)?.message)
    return null
  }
}

/** Language used for a program's code snippets, or null when it does not get snippets. */
export const CODE_SNIPPET_LANGUAGES: Record<string, string> = {
  cse: 'c',
  bca: 'c',
}

/**
 * The programs that get example code snippets (the rest get diagrams only).
 * Language comes from the map above.
 */
export function codeSnippetLanguageForProgram(program: string): string | null {
  return CODE_SNIPPET_LANGUAGES[(program || '').toLowerCase()] || null
}
