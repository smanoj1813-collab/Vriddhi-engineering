// src/modules/prep/aptitudeBriefs.ts
//
// The five additional placement-prep briefs the hub renders beneath the
// aptitude tiles and company strip. They are intentionally "short,
// knowledge-rich": a one-line blurb in the card and a fuller explanation
// (markdown, rendered with PrepMarkdown) on tap. They are NOT published
// catalog topics — no analytics, no counts — so keep them honest to that.

export interface PrepBrief {
  id: string;
  monogram: string;
  title: string;
  blurb: string;
  /** Markdown explanation — heading, paragraphs, bullets. */
  body: string;
}

export const APTITUDE_BRIEFS: PrepBrief[] = [
  {
    id: 'psychometric',
    monogram: 'PS',
    title: 'Psychometric',
    blurb: 'Personality, ability and fit — the measurement side of selection.',
    body: `# Psychometric

**What it is.** A suite of instruments measuring the traits, abilities and tendencies underneath day-to-day performance and fit. The common families are personality (the Big Five: Openness, Conscientiousness, Extraversion, Agreeableness, Neuroticism), cognitive ability (fluid / numerical / verbal reasoning, memory), aptitude (specific skills a job demands), and situational / emotional judgement (how a person handles conflict, pressure and other people). Unlike an aptitude test, psychometrics are not solved — they describe you, and recruiters check your responses for consistency rather than for a correct answer.

**How it is scored.** Most results are percentiles or z-scores against a reference sample, not pass/fail grades. A percentile is an index, not a fact about you: a 70th-percentile result means "higher than 70% of the sample", not an ability threshold. Multiple constructs are usually combined — conscientiousness together with emotional stability together with patience — so that no single trait alone governs a hiring outcome.

**How to prepare.** Be honest. Fake-good or fake-bad answers break the internal consistency checks the instrument is built to detect, and conscientiousness is exactly the trait an honest respondent reliably scores highly. Take a practice instrument so the format no longer surprises you on the day. Read which construct the test is drawing conclusions from — if it asks about handling deadlines, that is usually conscientiousness, not intelligence.

**Common traps.** Treating it as "a test to pass" and out-answering it; over-reading one trait in isolation; ignoring the non-verbal situational-judgement instruments; and answering as though it were a timed speed test — it is not scored for speed.`,
  },
  {
    id: 'game-based-aptitude',
    monogram: 'GB',
    title: 'Game-based aptitude',
    blurb: 'Game-like tasks that watch attention, speed, strategy and risk.',
    body: `# Game-based aptitude

**What it is.** A game-like scenario designed to be read as a test: arcade-style reaction-time tasks, 3D decision simulations, multi-agent scenarios and logic-puzzle games. The task is a game, but the instrument is the measurement. Recruiters use this because humans respond to a low-stakes, game-shaped task differently from an academic one — it surfaces the unscripted behaviour (attention, recovery from setbacks, tolerance for risk) in a way a written test does not.

**What it measures.** Sustained attention and vigilance; reaction time under mild time pressure; multi-tasking and switching; adaptive strategy under feedback; risk and loss tolerance; emotional self-regulation; and, in multiplayer versions, how you collaborate and push back.

**How to prepare.** Practice the underlying skills, not a specific game. Play any reaction-time or puzzle game for the same five minutes you would spend on a paper test — attention, timing, pattern recognition and fast recovery after a miss all transfer. Keep steady under mild noise and time pressure; that is the point of the test, and being calm under it is a skill to be rehearsed.

**Common traps.** Over-training on one game and getting brittle when the mechanics change; treating a bad play as a score that follows you into the job; ignoring the multiplayer instruments (you are measured on how you handle other people, not on solo points); and assuming every reaction-time game is the same — the specific mapping differs and you are allowed to know that. Do not try to predict the questions or "game the game" in ways the creator deliberately checks for; honesty is scored.`,
  },
  {
    id: 'crypt-arithmetic',
    monogram: 'CA',
    title: 'Crypt arithmetic',
    blurb: 'Letters decoded into numbers, solved with column carries and logic.',
    body: `# Crypt arithmetic

**What it is.** A class of cipher puzzle: letters (or words) stand for numbers or values and a set of equations uses that mapping to hide a single number. The classic form is the alphametic — each letter is a digit 0-9, with no leading zeros and a unique mapping — and modern placement versions add base-n, multi-word and weight-preserving variants on top of the same ideas.

**Core techniques.**

- Start with the most constrained positions — often the leading letters on the right-most columns, where a value of 0 is impossible under the leading-zero rule.
- Enumerate the carries. Write the column-by-column addition out explicitly (digit + carry from the right + carry from the left).
- Respect the rules: no leading zero on multi-digit words, one letter-one digit-unique mapping.
- Look for forced assignments — a letter appearing in both sides of an addition, or in a known column sum, is often fixed by elimination.
- Verify the whole result by re-reading the columns top to bottom — a single missed carry is the most common error in this family.

**How to prepare.** Time the whole set at 3-5 minutes; work in pen; write the column arithmetic out rather than doing it in your head; check every answer-space against the uniqueness rules.

**Common traps.** Treating "1 = letter" and "another letter = 1" as interchangeable; brute-forcing the full alphabet instead of walking the constrained cases; forgetting that a column sum of 10 or more carries into the next column.`,
  },
  {
    id: 'data-interpretation',
    monogram: 'DI',
    title: 'Data interpretation',
    blurb: 'Read tables and charts precisely — then cross-check with a second method.',
    body: `# Data interpretation

**What it is.** Reading the figures and figures-free tables that show up in a placement test — bar, line and pie charts, rank tables, flow diagrams, trend data, mixed-unit and group-by-group tables — and drawing a valid conclusion from them.

**Core techniques.**

- Read the axes first, with units and scale. A bar that looks three times a second bar might be three times only if the scale starts at zero.
- Work with percentages, ratios and rates, not just absolute values — a percent change is often the actual finding.
- Validate. Take the row or group you are leaning on and re-derive it with a different method — a percentage-change check is often easier than trusting a second chart.
- Check order and direction. "Higher", "lower" and "moved by" comparisons need a consistent sign convention.
- Treat uncertainty as data — when a chart shows a trend without exact values, report the direction with a range, not a false exact figure.

**How to prepare.** Daily for 10-15 minutes: charts, tables, rank-order questions — always with a second independent check on the conclusion, and time the work to the test's pace.

**Common traps.** Rounding early; misreading a scale (confusing 10% of 100 with 10% of some other base); answering from the prettiest chart instead of the most applicable one; accepting a ranking as given without checking the base-10 axis on both bar series.`,
  },
  {
    id: 'essay-writing',
    monogram: 'EW',
    title: 'Essay writing',
    blurb: 'The timed persuasive and argumentative essay — plan, evidence, structure.',
    body: `# Essay writing

**What it is.** A timed response to a prompt: a persuasive or argumentative structure, scored on clarity of thesis, evidence and structure rather than raw content.

**The classic structure.**

1. Introduction — one clear thesis sentence.
2. Body — two to three developed points, each with a concrete reason and a short example.
3. Counter-argument — one brief line acknowledging the opposing view and where it holds.
4. Conclusion — restate the thesis, add the one sentence that matters.

**Time budget.** About 5 minutes to plan, 10-12 minutes to write, 3 minutes to proof and fix. Under time pressure, the plan usually matters more than the individual points.

**How to prepare.** Practise with random prompts — choose a topic, write the thesis first, outline around it, and then write. Check every paragraph for a single idea; a paragraph with two clear points is a sign of two paragraphs.

**Common traps.** No thesis — a meandering middle that never reaches a position; evidence you cannot actually cite; long introductions; a story that is not an argument; and the temptation to crib from a friend or a model answer — every audience rewards first-person, specific writing.`,
  },
];
