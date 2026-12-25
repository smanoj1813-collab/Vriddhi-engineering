// src/routes/ai-questions.ts
import * as express from 'express'
import { db } from '../config/firebase'
import { verifyAuth, requireRole, AuthenticatedRequest, resolveCollegeId } from '../middleware/auth'
import { checkTier, enforceQuestionLimit, incrementUsage } from '../middleware/tierCheck'
import { aiGenerationLimiter } from '../middleware/rateLimit'
import { FieldValue } from 'firebase-admin/firestore'
import { geminiClient, openaiClient, deepseekClient, getAvailableProviders } from '../config/aiProviders'
import { findDuplicateMatches, type DuplicateBankEntry } from '../questionDuplicate'
import { generateWithGeminiFallback, readGeminiUsage } from '../config/aiModels'
import { generateContentWithCache } from '../ai/contentEngine'
import { buildLanguagePromptBlock, getLanguageDefinition, normalizeLanguage } from '../services/languages'

const WRITE_ROLES = ['superadmin', 'admin', 'principal', 'hod', 'faculty', 'mentor']
const MAX_SAVE_BATCH = 50

const router = express.Router()

// ─── SHARED GENERATION LOGIC ───
async function handleGenerateQuestions(req: AuthenticatedRequest, res: express.Response) {
  const config = req.body
  const startTime = Date.now()
  const userId = req.user!.uid
  const collegeId = resolveCollegeId(req)

  // Verbose generation logging is opt-in (AI_GENERATE_DEBUG=true) so request
  // metadata is not written to Cloud Logging in production by default.
  const debugLog =
    process.env.AI_GENERATE_DEBUG === 'true'
      ? (...args: unknown[]) => { console.log('[AI Generate]', ...args) }
      : () => {}

  debugLog('Request:', JSON.stringify({
    userId,
    collegeId: collegeId || 'null',
    topic: config.topic,
    subject: config.subject,
    questionType: config.questionType,
    difficulty: config.difficulty,
    count: config.count,
    numQuestions: config.numQuestions,
  }))

  try {
    // ─── Provider availability + safe fallback ───
    // The requested provider is a PREFERENCE, not a hard requirement: faculty
    // should keep working when the default provider's key is missing and another
    // provider is configured. Escalate only when nothing is configured at all.
    const requestedProvider = (config.provider || 'gemini') as 'gemini' | 'openai' | 'deepseek'
    const availableProviders = getAvailableProviders()
    const warnings: string[] = []

    const providerOrder = ['gemini', 'openai', 'deepseek'] as const
    let provider = requestedProvider

    if (!availableProviders[requestedProvider]) {
      const fallback = providerOrder.find((p) => availableProviders[p])
      if (!fallback) {
        res.status(400).json({
          error: "No AI provider is available. Set GEMINI_API_KEY (the default provider) or another provider's key — OPENAI_API_KEY / DEEPSEEK_API_KEY — in functions/.env for local runs or as Cloud Functions secrets in production, then redeploy the functions.",
        })
        return
      }
      warnings.push(
        `Requested provider '${requestedProvider}' is not available (no API key configured) — used '${fallback}' instead.`
      )
      provider = fallback
    }

    // ─── Normalize config ───
    const numQuestions = config.count || config.numQuestions || 5
    const normalizedConfig = {
      ...config,
      numQuestions,
      course: config.course || config.courseName || 'B.Com',
      courseId: config.courseId || '',
      courseName: config.courseName || '',
      courseCode: config.courseCode || '',
      curriculumId: config.curriculumId || '',
      moduleId: config.moduleId || '',
      moduleName: config.moduleName || '',
      moduleNo: config.moduleNo || 0,
      language: normalizeLanguage(config.language),
      branch: config.branch || '',
      batch: config.batch || '',
      chapter: config.chapter || '',
      unit: config.unit || '',
      marks: config.marks || 1,
      learningOutcomes: config.learningOutcomes || [],
      topics: config.topics || [],
      // Map assessment types -> AI prompt types
      questionType: mapQuestionTypeForAI(config.questionType || 'mcq'),
    }

    let rawResponse: string

    if (provider === 'gemini') {
      const client = geminiClient()
      if (!client) {
        res.status(500).json({ error: 'Gemini client not initialized. Check GEMINI_API_KEY.' })
        return
      }
      const prompt = buildPrompt(normalizedConfig)
      // Item 4.1: the same syllabus slot (course, module, unit, chapter, type,
      // difficulty, language, count, marks) is generated ONCE no matter how many
      // teachers press Generate. Only content-addressing fields are in the key —
      // no college, no user — so nothing personal can be served from the cache.
      const generated = await generateContentWithCache(
        {
          kind: 'questionSet',
          key: [
            normalizedConfig.courseCode || normalizedConfig.courseName || normalizedConfig.course,
            normalizedConfig.moduleNo || '',
            normalizedConfig.moduleName || '',
            normalizedConfig.chapter || '',
            normalizedConfig.unit || '',
            (normalizedConfig.topics || []).join(','),
            normalizedConfig.questionType,
            config.difficulty || '',
            normalizedConfig.language || '',
            normalizedConfig.numQuestions,
            normalizedConfig.marks,
            // The human-set extra instruction changes the output, so it must
            // change the key — otherwise two teachers asking for different
            // things would share one entry.
            String(config.additionalInstructions || '').slice(0, 200),
          ].join('|'),
          tier: 'quality',
          prompt,
          responseMimeType: 'application/json',
          parse: (raw) => raw,
        },
        {
          generate: async () =>
            // Question generation is a QUALITY-tier job (mis-generated syllabus
            // content is reviewed by humans, so cheaping out costs more than it
            // saves). The fallback ladder stays inside the generator.
            (async () => {
              const result = await generateWithGeminiFallback('quality', (modelId) =>
                client.getGenerativeModel({ model: modelId }).generateContent(prompt))
              const usage = readGeminiUsage((result.result.response as any).usageMetadata)
              return {
                raw: result.result.response.text(),
                model: result.model,
                tokensIn: usage.tokensIn,
                tokensOut: usage.tokensOut,
                thinkingTokens: usage.thinkingTokens,
                cachedTokens: usage.cachedTokens,
              }
            })(),
        },
      )
      rawResponse = generated.content
    }
    else if (provider === 'openai') {
      const client = openaiClient()
      if (!client) {
        res.status(500).json({ error: 'OpenAI client not initialized. Check OPENAI_API_KEY.' })
        return
      }
      const completion = await client.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: buildPrompt(normalizedConfig) }],
        response_format: { type: 'json_object' },
      })
      rawResponse = completion.choices[0].message.content || ''
    }
    else if (provider === 'deepseek') {
      const client = deepseekClient()
      if (!client) {
        res.status(500).json({ error: 'DeepSeek client not initialized. Check DEEPSEEK_API_KEY.' })
        return
      }
      const completion = await client.chat.completions.create({
        model: 'deepseek-chat',
        messages: [{ role: 'user', content: buildPrompt(normalizedConfig) }],
        response_format: { type: 'json_object' },
      })
      rawResponse = completion.choices[0].message.content || ''
    }
    else {
      res.status(400).json({ error: `Unsupported provider: ${provider}` })
      return
    }

    debugLog('Raw response length:', rawResponse.length)

    // ─── Strip markdown code blocks ───
    let cleanedResponse = rawResponse.trim()
    if (cleanedResponse.startsWith('```json')) {
      cleanedResponse = cleanedResponse.replace(/^```json\n/, '').replace(/\n```$/, '')
    } else if (cleanedResponse.startsWith('```')) {
      cleanedResponse = cleanedResponse.replace(/^```\n/, '').replace(/\n```$/, '')
    }

    // ─── Parse response ───
    let parsed: any
    try {
      parsed = JSON.parse(cleanedResponse)
    } catch (parseErr) {
      console.error('JSON parse error:', parseErr)
      console.error('Raw response preview:', rawResponse.substring(0, 1000))
      res.status(500).json({
        error: 'Failed to parse AI response',
        rawResponse: rawResponse.substring(0, 500),
      })
      return
    }

    const questions = Array.isArray(parsed) ? parsed : parsed.questions || []

    if (!Array.isArray(questions) || questions.length === 0) {
      res.status(500).json({
        error: 'AI returned no questions',
        rawResponse: rawResponse.substring(0, 500),
      })
      return
    }

    debugLog('Parsed', questions.length, 'questions')

    // ─── Build generationConfig with no undefined values ───
    const generationConfig = {
      difficulty: normalizedConfig.difficulty,
      questionType: normalizedConfig.questionType,
      course: normalizedConfig.course,
      branch: normalizedConfig.branch,
      subject: normalizedConfig.subject,
      topic: normalizedConfig.topic,
      marks: normalizedConfig.marks,
      language: normalizedConfig.language,
      chapter: normalizedConfig.chapter,
      unit: normalizedConfig.unit,
      curriculumId: normalizedConfig.curriculumId,
      courseId: normalizedConfig.courseId,
      courseName: normalizedConfig.courseName,
      courseCode: normalizedConfig.courseCode,
      moduleId: normalizedConfig.moduleId,
      moduleName: normalizedConfig.moduleName,
      moduleNo: normalizedConfig.moduleNo,
      learningOutcomes: normalizedConfig.learningOutcomes,
    }

    // ─── Prepare response data (JSON-safe, NO FieldValue) ───
    const isoNow = new Date().toISOString()
    const responseQuestions = questions.map((q: any, index: number) => {
      const normalized = normalizeQuestion(q, normalizedConfig)
      return {
        ...normalized,
        id: `ai-${Date.now()}-${index}`,
        generatedBy: userId,
        collegeId: collegeId || null,
        provider,
        generationConfig,
        createdAt: isoNow,
        updatedAt: isoNow,
        source: 'ai',
        isAIGenerated: true,
      }
    })

    // ─── Duplicate guard ───
    // The generator can produce questions that are materially the same as ones
    // already in the bank. Check each question against the recent same-subject
    // bank before it reaches the client; flag near-duplicates, keep distinct
    // ones clean. Never blocks generation.
    const duplicateBank = await loadDuplicateBank(collegeId || '', normalizedConfig.subject)
    const duplicateSummary = applyDuplicateGuard(responseQuestions, duplicateBank)

    // Generation does NOT auto-save. The client is responsible for saving the
    // reviewed questions through /api/ai-questions/save or the question bank.
    // This prevents duplicate documents when the UI performs its own save step.

    // ─── Log generation usage ───
    await db.collection('ai_generation_logs').add({
      userId,
      collegeId: collegeId || null,
      provider,
      numQuestions: questions.length,
      config: normalizedConfig,
      generationTime: Date.now() - startTime,
      savedIds: [],
      createdAt: FieldValue.serverTimestamp(),
    })

    // ─── Update tier usage counters ───
    await incrementUsage(userId, questions.length)

    res.json({
      success: true,
      questions: responseQuestions,
      provider,
      warnings,
      generationTime: Date.now() - startTime,
      savedCount: 0,
      savedIds: [],
      duplicateSummary,
    })
  } catch (err: any) {
    console.error('[AI Generate] CRITICAL ERROR:', err)
    console.error('[AI Generate] Stack:', err.stack)
    res.status(500).json({
      error: err.message || 'Failed to generate questions',
      stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
    })
  }
}

// ─── POST /api/ai-questions/generate ───
// FIX: Removed strict validateRequest to unblock faculty — validation was rejecting valid payloads
// Schema now permissive, but we bypass it entirely for now and rely on handleGenerateQuestions normalization
router.post(
  '/generate',
  verifyAuth,
  requireRole(...WRITE_ROLES),
  checkTier,
  enforceQuestionLimit,
  aiGenerationLimiter,
  handleGenerateQuestions
)

// ─── POST /api/ai/generate-questions (ALIAS for frontend compatibility) ───
router.post(
  '/generate-questions',
  verifyAuth,
  requireRole(...WRITE_ROLES),
  checkTier,
  enforceQuestionLimit,
  aiGenerationLimiter,
  handleGenerateQuestions
)

// ─── POST /api/ai-questions/save ───
router.post(
  '/save',
  verifyAuth,
  requireRole(...WRITE_ROLES),
  async (req: AuthenticatedRequest, res) => {
    try {
      const { questions } = req.body
      const userId = req.user!.uid

      if (!Array.isArray(questions) || questions.length === 0) {
        res.status(400).json({ error: 'Questions array is required' })
        return
      }
      if (questions.length > MAX_SAVE_BATCH) {
        res.status(400).json({ error: `At most ${MAX_SAVE_BATCH} questions per request` })
        return
      }

      const collegeId = resolveCollegeId(req)
      if (!collegeId) {
        res.status(400).json({ error: 'collegeId is required' })
        return
      }

      const batch = db.batch()
      const savedQuestions: any[] = []
      const savedIds: string[] = []
      const now = new Date().toISOString()

      for (const q of questions) {
        if (q.collegeId && q.collegeId !== collegeId && req.user!.role !== 'superadmin') {
          res.status(403).json({ error: 'Forbidden: cross-college save rejected' })
          return
        }

        const existingId = q.firestoreId || q.id
        const isExisting = Boolean(existingId && !String(existingId).startsWith('ai-'))
        const docRef = isExisting
          ? db.collection('questions').doc(String(existingId))
          : db.collection('questions').doc()

        if (isExisting) {
          const existing = await docRef.get()
          if (!existing.exists) {
            res.status(404).json({ error: `Question ${existingId} not found` })
            return
          }
          const existingCollege = existing.data()?.collegeId
          if (existingCollege && existingCollege !== collegeId && req.user!.role !== 'superadmin') {
            res.status(403).json({ error: 'Forbidden: cannot update another college question' })
            return
          }
        }

        const {
          id: _id,
          firestoreId: _fid,
          generatedAt: _g,
          createdBy: _cb,
          createdByName: _cbn,
          collegeId: _cid,
          createdAt: _ca,
          updatedBy: _ub,
          ...rest
        } = q
        const data: Record<string, unknown> = {
          ...rest,
          updatedBy: userId,
          collegeId,
          updatedAt: FieldValue.serverTimestamp(),
          searchKeywords: (rest.searchKeywords || buildSearchKeywords(rest)),
          isAIGenerated: true,
          reviewed: true,
        }
        if (!isExisting) {
          data.createdBy = userId
          data.createdByName = req.user?.name || 'Unknown'
          data.createdAt = now
        }

        if (isExisting) {
          batch.update(docRef, data)
        } else {
          batch.set(docRef, data)
        }
        savedIds.push(docRef.id)
        savedQuestions.push({ ...data, id: docRef.id, firestoreId: docRef.id, collegeId })
      }

      await batch.commit()

      res.status(201).json({
        success: true,
        savedCount: savedQuestions.length,
        importedIds: savedIds,
        createdIds: savedIds,
        questions: savedQuestions,
      })
    } catch (err: any) {
      console.error('Save questions error:', err)
      res.status(500).json({ error: err.message || 'Failed to save questions' })
    }
  }
)

// ─── GET /api/ai-questions/history ───
router.get('/history', verifyAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.user!.uid
    const limit = Math.min(parseInt(req.query.limit as string) || 20, 100)

    const snapshot = await db
      .collection('ai_generation_logs')
      .where('userId', '==', userId)
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get()

    const history = snapshot.docs.map((doc: any) => ({
      id: doc.id,
      ...doc.data(),
    }))

    res.json({ success: true, history })
  } catch (err: any) {
    console.error('History error:', err)
    res.status(500).json({ error: err.message || 'Failed to fetch history' })
  }
})

// ─── Duplicate guard ────────────────────────────────────────────────────────
// Load a bounded bank of existing questions to check the generated ones
// against. Never throws — a guard failure must not block generation.
async function loadDuplicateBank(collegeId: string, subject: string | undefined): Promise<DuplicateBankEntry[] | null> {
  if (!collegeId) return null
  const wantSubject = String(subject || '').trim()
  const entriesFrom = (docs: any[]): DuplicateBankEntry[] =>
    docs
      .map((doc) => ({ id: String(doc.id), text: String(doc.data()?.text || '').trim() }))
      .filter((e) => e.text.length > 0)
  try {
    if (wantSubject) {
      // Subject-scoped first — the same-subject bank is where duplicates live.
      const sameSubject = await db
        .collection('questions')
        .where('collegeId', '==', collegeId)
        .where('subject', '==', wantSubject)
        .orderBy('createdAt', 'desc')
        .limit(120)
        .get()
      const entries = entriesFrom(sameSubject.docs)
      if (entries.length > 0) return entries
      // Subject-specific bank was empty (or relabeled) — fall back to a bounded
      // college-wide sample so the guard still checks something.
    }
    const recent = await db
      .collection('questions')
      .where('collegeId', '==', collegeId)
      .orderBy('createdAt', 'desc')
      .limit(120)
      .get()
    return entriesFrom(recent.docs)
  } catch (err: any) {
    console.warn('[AI Generate] duplicate bank load failed:', err?.message || err)
    return null
  }
}

function applyDuplicateGuard(questions: any[], bank: DuplicateBankEntry[] | null) {
  const summary = { checked: questions.length, flagged: 0, skipped: 0 }
  for (const q of questions) {
    if (!bank || bank.length === 0) {
      summary.skipped += 1
      q.duplicateCheck = { near: false, action: 'skipped', similarity: 0, matchedIds: [], reason: bank ? 'empty-bank' : 'no-bank' }
      continue
    }
    const matched = findDuplicateMatches(q.text, bank)
    const near = matched.length > 0
    if (near) summary.flagged += 1
    q.duplicateCheck = {
      near,
      action: near ? 'flagged' : 'clean',
      similarity: matched[0]?.similarity ?? 0,
      matchedIds: matched.map((m) => m.id),
    }
  }
  return summary
}

function buildPrompt(config: any): string {
  // Map to prompt-friendly type
  const aiType = config.questionType || 'mcq'

  const optionFormat =
    aiType === 'mcq'
      ? `, "options": [{"label":"A","text":"Option A text here"}, {"label":"B","text":"Option B text here"}, {"label":"C","text":"Option C text here"}, {"label":"D","text":"Option D text here"}], "correctAnswer": "A"`
      : aiType === 'true_false'
      ? `, "options": [{"label":"A","text":"True"}, {"label":"B","text":"False"}], "correctAnswer": "A"`
      : aiType === 'matching'
      ? `, "options": [{"label":"A","text":"Item A","matchWith":"Match 1"}, {"label":"B","text":"Item B","matchWith":"Match 2"}], "correctAnswer": {"A":"Match 1","B":"Match 2"}`
      : ''

  const moduleInfo = config.moduleName
    ? `Module ${config.moduleNo ? config.moduleNo + ': ' : ''}${config.moduleName}`
    : ''

  const chapterUnitInfo = config.chapter || config.unit
    ? `Chapter: ${config.chapter || 'N/A'}, Unit: ${config.unit || 'N/A'}`
    : ''

  const learningOutcomesInfo = config.learningOutcomes?.length
    ? `Learning Outcomes to cover: ${config.learningOutcomes.join('; ')}`
    : ''

  const topicsInfo = config.topics?.length
    ? `Topics: ${config.topics.join(', ')}`
    : ''

  const lang = getLanguageDefinition(config.language)
  const languageBlock = buildLanguagePromptBlock(config.language)

  return `Generate ${config.numQuestions} ${config.difficulty} ${aiType} questions for ${config.course} ${config.branch}, Subject: ${config.subject}, Topic: ${config.topic || config.topics?.[0] || ''}.
${moduleInfo}
${chapterUnitInfo}
${topicsInfo}
${learningOutcomesInfo}

${languageBlock}
Output language: ${lang.promptName}
Marks per question: ${config.marks}

Respond ONLY with a JSON array of questions in this exact format:
[
  {
    "text": "Question text here",
    "explanation": "Detailed explanation of the correct answer",
    "marks": ${config.marks},
    "topic": "${config.topic || config.topics?.[0] || ''}",
    "tags": ["${config.subject}", "${config.topic || ''}", "${config.difficulty}"],
    "difficulty": "${config.difficulty}",
    "questionType": "${aiType}"
    ${optionFormat}
  }
]

Rules:
- Each question must be educationally valuable and clear
- Explanations should be detailed enough for student learning
- Tags should help with categorization and search
- Ensure questions are appropriate for the specified difficulty level
- Return ONLY the JSON array, no additional text`
}

function normalizeQuestion(q: any, config: any): any {
  let options: string[] | undefined
  if (q.options) {
    if (Array.isArray(q.options)) {
      options = q.options.map((opt: any) => {
        if (typeof opt === 'string') return opt
        if (opt && typeof opt === 'object') {
          return opt.text || opt.label || String(opt)
        }
        return String(opt)
      }).filter(Boolean)
    } else if (typeof q.options === 'object' && q.options !== null) {
      options = Object.values(q.options).map((val: any) => {
        return typeof val === 'string' ? val : String(val)
      }).filter(Boolean)
    }
  }

  let correctAnswer = q.correctAnswer
  if (correctAnswer !== undefined && correctAnswer !== null) {
    if (typeof correctAnswer === 'number') {
      correctAnswer = String.fromCharCode(65 + correctAnswer)
    } else if (typeof correctAnswer === 'object' && correctAnswer !== null) {
      correctAnswer = correctAnswer.label || correctAnswer.text || 'A'
    } else {
      correctAnswer = String(correctAnswer).trim()
    }
  }

  // Map AI prompt types back to questionBank types
  const rawType = q.type || q.questionType || config.questionType || 'mcq'
  let normalizedType = rawType
  if (rawType === 'mcq_single' || rawType === 'mcq_multiple') normalizedType = 'mcq'
  if (rawType === 'match_following') normalizedType = 'matching'

  return {
    text: q.text || '',
    type: normalizedType,
    difficulty: q.difficulty || config.difficulty || 'medium',
    marks: q.marks || config.marks || 1,
    subject: config.subject || '',
    topic: q.topic || config.topic || '',
    tags: Array.isArray(q.tags) ? q.tags : [config.subject, config.topic, config.difficulty].filter(Boolean),
    options,
    correctAnswer,
    explanation: q.explanation || '',
    unit: q.unit || config.unit || '',
    chapter: q.chapter || config.chapter || '',
    branch: config.branch || '',
    batch: config.batch || '',
    // ═══ Curriculum Linkage ═══
    curriculumId: config.curriculumId || '',
    courseId: config.courseId || '',
    courseName: config.courseName || '',
    courseCode: config.courseCode || '',
    moduleId: config.moduleId || '',
    moduleName: config.moduleName || '',
    moduleNo: config.moduleNo || 0,
    learningOutcomes: config.learningOutcomes || [],
    bloomLevel: q.bloomLevel || config.bloomLevel || '',
    language: normalizeLanguage(config.language || q.language),
    status: 'active',
  }
}

function mapQuestionTypeForAI(type: string): string {
  if (type === 'mcq_single' || type === 'mcq_multiple') return 'mcq'
  if (type === 'match_following') return 'matching'
  return type
}

function buildSearchKeywords(q: any): string[] {
  return [
    q?.text,
    q?.subject,
    q?.topic,
    q?.chapter,
    q?.unit,
    ...(Array.isArray(q?.tags) ? q.tags : []),
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase())
}

export { router }