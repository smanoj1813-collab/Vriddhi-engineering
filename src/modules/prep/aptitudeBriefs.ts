// src/modules/prep/aptitudeBriefs.ts
//
// The placement-band sections the hub renders beneath the aptitude tiles
// and the company strip. This is a FULL theory structure (per the project's
// brief: "psychometric, game-based aptitude, crypt arithmetic, data
// interpretation, essay writing"), organised as five category groups of
// per-topic sections. It is intentionally theory-only — no practice questions,
// no PYQs, no mocks — because that content is to be added later, from the
// approved question-bank phase.
//
// Every section renders with PrepMarkdown, so the same supported syntax rules
// apply (#, ##, ### headings, bullets, numbered lists, **bold**, *italic*,
// `code`, $math$). Do not fabricate data: if a diagram, worked example or a
// number (e.g. "1 Hrs") is shown, it stays generic — it is the shape of the
// exam, not a published answer key.

export interface PrepSection {
  id: string;
  monogram: string;
  title: string;
  blurb: string;
  /** Markdown explanation — heading, paragraphs, bullets, formulas. */
  body: string;
}

export interface PrepSectionCategory {
  id: string;
  /** Small-caps label shown above the group. */
  caption: string;
  sections: PrepSection[];
}

export const APTITUDE_CATEGORIES: PrepSectionCategory[] = [
  {
    id: 'psychometric',
    caption: 'Psychometric',
    sections: [
      {
        id: 'psychometric-theory',
        monogram: 'PT',
        title: 'Psychometric theory',
        blurb: 'Definition, objectives, characteristics, types of tests, how to answer.',
        body: `# Psychometric theory

**Definition.** Psychometrics is the field concerned with the theory and technique of measuring mental capacities and the attributes that are thought to underlie behaviour — personality, cognitive abilities, aptitudes and emotional/situational judgement. The instruments are not solved; they describe you.

**Objectives.** They serve three purposes: to rank and compare candidates on consistent scales, to measure how well someone is likely to fit a job, and to identify weak points or interests worth attention before placement.

**Characteristics.** Standardised (every candidate takes the same instrument on a comparable basis), scored objectively (not by personal impressions), and honest by construction — a suitably consistent respondent scores reliably, a random one scores not.

**Types of test.**
- Personality tests — Big Five and similar frameworks (Openness, Conscientiousness, Extraversion, Agreeableness, Neuroticism).
- Cognitive ability tests — fluid / numerical / verbal reasoning and working memory.
- Aptitude tests — specific skills a job demands.
- Situational-judgement tests — how a person handles conflicts, pressures and people.

**Tips and how to answer.**
- Be honest. Fake-good or fake-bad answers break the internal consistency checks the instrument is built to detect.
- Take the format seriously. A practice instrument removes the day-of surprise that throws off more people than difficulty does.
- Read what the test asks about before answering — a deadline item is usually conscientiousness, not intelligence.
- Do not answer as if it were a timed speed test. It is not scored for speed.`,
      },
      {
        id: 'personality-test',
        monogram: 'PN',
        title: 'Personality test',
        blurb: 'Theory, open-ended and statement-based questions, how to take the test.',
        body: `# Personality test

**Theory.** A personality test measures the stable, enduring tendencies that shape how a person approaches tasks and people — energy, patience, openness, reliability, the way someone handles discomfort and conflict. It is distinct from aptitude, which measures ability, and from psychometrics generally, which also include cognitive and situational instruments.

**Open-ended items.** The test asks you to describe how you would handle a situation, or to write about a moment that surprised you. There is no right answer, but good answers share three habits: specific (an actual situation, not a generalisation), honest (the behaviour you would actually show), and bounded (one real event, not a full essay).

**Statement-based items.** The test presents statements about yourself and asks you to agree, disagree or partially agree. Examples of the pattern: "I finish tasks before I start new ones", "I get stressed in tight deadlines", "I prefer solitude to working in groups". There is no correct answer; the test is measuring the pattern of your agreement, so do not answer as though one trait were \*more\* desirable.

**How to take the test.**
- Read the whole item before answering — skimming breaks the research the test relies on.
- Answer for yourself. The scorer is not trying to find your traits by catching you out.
- Keep a consistent pace. Rushing produces the fake-good answers that break consistency checks.`,
      },
      {
        id: 'emotional-intelligence',
        monogram: 'EI',
        title: 'Emotional intelligence',
        blurb: 'Theory and how it is measured in a selection context.',
        body: `# Emotional intelligence

**Theory.** Emotional intelligence is the ability to perceive, understand, use and manage emotions — your own and those of others. It has four components:

1. **Self-awareness** — knowing your own moods and triggers.
2. **Self-management** — regulating your impulses and reactions under pressure.
3. **Social awareness** — reading other people's moods and motivations.
4. **Social skills** — communicating, influencing and resolving conflict with others.

**Why recruiters measure it.** It predicts how someone handles pressure, conflict and feedback better than any ability test, and it is the one trait most explicitly named in job descriptions for people-facing roles.

**How to answer.** Be specific and honest about a moment that actually happened. "I handled the conflict well" is a weak answer; "I noticed the other person was frustrated and asked them to say what was wrong first" is a stronger one. Self-awareness and self-management items are not game-able — they are the same skill the job requires.`,
      },
    ],
  },
  {
    id: 'game-based-aptitude',
    caption: 'Game-based aptitude',
    sections: [
      {
        id: 'digit-challenge',
        monogram: 'DC',
        title: 'Digit challenge',
        blurb: 'Mathematical operations solved once — using only the digits you are given.',
        body: `# Digit challenge

**What it is.** You are given a few digits and a target. You solve it with mathematical operations — addition, subtraction, multiplication, division — using only those digits. The point is to simplify problems by recognising the operations and identities that act on a small set of numbers.

**Core techniques.**
- Write down every allowed operation before touching the digits — it prevents "fake" solutions that use operations you do not have.
- Work out which digits combine into small, known results — 10s, 20s and 5s are often forced.
- Check that each digit is used exactly once and that the result matches the target.

**How to prepare.** Practice the basic identities (squares, doubles, halves, 1+2×3=7 family) and the habit of checking the same trick in both forward and backward directions.`,
      },
      {
        id: 'motion-challenge',
        monogram: 'MC',
        title: 'Motion challenge',
        blurb: 'Planning ahead and finding the shortest path through a maze.',
        body: `# Motion challenge

**What it is.** You are given a grid and a start and end point. Your job is to find the path — and to find it in as few steps as possible.

**What it measures.** Plan-ahead ability (does the player sequence moves or act reactively?), path-finding skill, and the ability to recover from a misstep without the path unravelling.

**How to prepare.** Plan several grids cold, mark the distance budget, then check your route against the start and end. The strongest pattern in this family is drawing the maze first (paper, grid, ballpoint), then naming the moves out loud, then verifying the end point.`,
      },
      {
        id: 'geosudo-challenge',
        monogram: 'GS',
        title: 'GeoSudo challenge',
        blurb: 'Find a missing symbol in a 4×4 or 5×5 grid, sudoku-style.',
        body: `# GeoSudo challenge (deductive-logical)

**What it is.** A geometric Sudoku: the grid is filled with symbols, shapes or patterns with constraints (no duplicate in a row, column or sub-box). You find the missing symbol in a cell given this constraint.

**How to prepare.** Learn the constraint rules of the family before touching any question. Then make a forced/elimination pass: in any row, column or box that contains a symbol, every other cell can be eliminated. Then look for a missing symbol in any box with only two viable candidates — use the elimination that box gives you to determine the other cell. The strongest pattern is "box first, row second, column last".`,
      },
      {
        id: 'spacio-challenge',
        monogram: 'SC',
        title: 'Spacio challenge',
        blurb: 'Find the pair of figures that follows the same rule as the question pair.',
        body: `# Spacio challenge (inductive-logical)

**What it is.** You are given a pair of figures (the question) and a set of pairs to choose from. In the question, the second figure is generated from the first by some rule — rotate, reflect, shift, invert, mix. Your job is to apply the same rule to the question's second pair.

**What it measures.** Inductive reasoning: can you find the rule rather than the answer?

**How to prepare.** Name the features of a figure (shape, size, number of elements, color, fill, orientation) before looking at the options. Test the simple rules first (rotation, reflection, swap) and only consider the complex ones after the simple ones fail. Then verify the rule against the question's own pair — a rule that fails on the question pair is not the rule.`,
      },
      {
        id: 'grid-challenge',
        monogram: 'GC',
        title: 'Grid challenge',
        blurb: 'Comparing two grids and remembering coordinates — focus and multitasking.',
        body: `# Grid challenge

**What it is.** Two grids are shown, and you have two duties at once: checking whether they are identical, and remembering the coordinates of the items you need to find.

**What it measures.** Sustained attention and multitasking — the two duties pull in different directions simultaneously, and only the focused player notices the discrepancies.

**How to prepare.** The discipline is a memory checklist: track the coordinates as the grid is displayed, then re-scan both halves before answering. Never answer from memory alone.`,
      },
      {
        id: 'switch-challenge',
        monogram: 'SW',
        title: 'Switch challenge',
        blurb: 'A sequence of shapes, a code that permutes them — infer the code from input-output.',
        body: `# Switch challenge

**What it is.** A sequence of geometric shapes goes through a switch containing a code. The code changes the order of the shapes (swap, shift, reverse). You find the correct code from a given input-output pair.

**What it measures.** Pattern recognition and deductive-logical reasoning about transformations.

**How to prepare.** Write out the input order and the output order. Look at the pattern of the permutation: is it a swap of two positions, a rotation of the whole sequence, or a split? Then check the rule against the input-output pair before committing.`,
      },
    ],
  },
  {
    id: 'cryptarithmetic',
    caption: 'Crypt arithmetic',
    sections: [
      {
        id: 'crypt-arithmetic-basic',
        monogram: 'CB',
        title: 'Basic crypt arithmetic',
        blurb: 'The alphametic — letters decoded into numbers, no leading zeros, unique mapping.',
        body: `# Basic crypt arithmetic

**What it is.** A cipher puzzle: letters or words stand for numbers and a set of equations hides a single value. The classic form is the alphametic — each letter a digit 0-9 — and modern placement versions add base-n, multi-word and weight-preserving variants.

**Rules.**
- Each letter is a digit, each digit has at most one letter — the mapping is unique.
- No leading zero on multi-digit words.
- For $n$-digit words, a known letter appearing in the ones column is a useful starting pin.

**Core techniques.**
- Start with the most constrained positions, often the leading letters — a value of 0 is impossible there.
- Enumerate the carries column by column.
- Look for forced assignments — a letter appearing in both sides of an addition or in a known column sum is often fixed by elimination.
- Verify the whole result by re-reading every column.

**How to prepare.** Time the whole set to 3-5 minutes per puzzle; work in pen; write the column arithmetic out rather than doing it in your head; check every answer-space against the uniqueness rules.`,
      },
      {
        id: 'crypt-addition',
        monogram: 'CA',
        title: 'Cryptarithmetic addition',
        blurb: 'One to four numbers added column by column — carry and column sums.',
        body: `# Cryptarithmetic addition

**What it is.** Solving an addition puzzle — one number, two numbers, three numbers or four numbers — where the letters stand for digits and carries propagate through the columns.

**Techniques by number of numbers.**
- **One number:** a single digit — trivial, but use it to identify the forced assignments.
- **Two numbers:** the column sum of both plus the carry from the right must reproduce the result digit. Write the ones column, then the carry, then the tens column.
- **Three numbers:** the column sum is both digits plus the carry from the right. Carrying 2 or more into the next column changes the arithmetic — do not forget the carry of 2.
- **Four numbers:** the column sum is the sum of four digits plus the carry. Track the carry carefully — it can be 0, 1 or 2.

**How to prepare.** Write the column arithmetic out explicitly. A single missed carry is the most common error in this family. Verify every answer by re-adding all columns from right to left.`,
      },
      {
        id: 'crypt-multiplication',
        monogram: 'MX',
        title: 'Cryptarithmetic multiplication',
        blurb: 'One to four number multiplication, with the multiplication guidelines.',
        body: `# Cryptarithmetic multiplication

**What it is.** Solving a multiplication puzzle — one number, two numbers, three numbers or four numbers — where the letters stand for digits and the products carry through the columns.

**Techniques.**
- **One number:** find the digit of a single number that produces a given result.
- **Two numbers:** write the column multiplication out; the carry depends on the digit pairs in each column.
- **Three numbers:** partial products are added column by column with carries; track each partial product and sum.
- **Four numbers:** like three numbers, but track the additional carry and the extra column sum.

**Guidelines.** Start with the most constrained positions — a letter appearing in the right-most digits or in the left-most (non-leading) position. Look for forced assignments with carry — a column sum of 10 or more carries. Then verify each column against the total of the known letter values.`,
      },
      {
        id: 'crypt-division',
        monogram: 'DV',
        title: 'Cryptarithmetic division',
        blurb: 'Division of numbers with the cryp to — decompose and check.',
        body: `# Cryptarithmetic division

**What it is.** Division of numbers in the cryptarithmetic form — find the digits such that the quotient and remainder are consistent with the given multiplication.

**Techniques.**
- Write the division as a product and check the result.
- Use the multiplicative consistency — if $A \times B = C$, then both $C$ and $A$ can pin $B$ down.
- Verify every answer by re-multiplying and adding the remainder.

**How to prepare.** Practice with the simpler cases first — one number, then two — and check every result. The most common errors are wrong remainders and missed carries, both of which are caught by the multiply-and-verify step.`,
      },
    ],
  },
  {
    id: 'data-interpretation',
    caption: 'Data interpretation',
    sections: [
      {
        id: 'data-interpretation',
        monogram: 'DI',
        title: 'Data interpretation',
        blurb: 'Pie, tabular, bar, line and radar/web charts — read the axes, cross-check.',
        body: `# Data interpretation

**What it is.** Reading the charts and tables that show up in placement tests — then drawing a valid conclusion from them. The five families you will see:

- **Pie charts — proportions.** The whole shows 100%; each wedge is a fraction. Read the wedges by their relative size, not by their absolute value.
- **Tabular charts — rank-order data.** Read the axes first — both columns' units and scale — and validate the row you are leaning on.
- **Bar charts — magnitude.** A bar that looks three times another might be three times only if the scale starts at zero.
- **Line charts — trend over time.** The slope of the line is the finding; the Y axis can exaggerate or hide it if the scale is wrong.
- **Radar / web charts — multi-axis comparison.** Plot a candidate on every axis, then compare the shape to the score — the shape is the score.

**Core techniques.**
- Read the axes first — axes, units, scale.
- Work with percentages, ratios and rates, not absolute values. A percent change is often the actual finding.
- Validate: re-derive the row or group you are leaning on with a different method.
- Check order and direction — "higher", "lower" and "moved by" comparisons need consistent sign convention.
- Treat uncertainty as data — when a chart shows a trend without exact values, report the direction with a range.

**How to prepare.** 10-15 minutes daily of chart and table work — always with a second independent check on the conclusion, and time it to the test's pace.`,
      },
    ],
  },
  {
    id: 'essay-writing',
    caption: 'Written communication',
    sections: [
      {
        id: 'essay-writing',
        monogram: 'EW',
        title: 'Essay writing',
        blurb: 'The timed persuasive essay — plan, thesis, structure, evaluation.',
        body: `# Essay writing

**What it is.** A timed online written round that tests English competency — the persuasive or argumentative essay, scored on clarity of thesis, evidence and structure rather than raw content.

**The classic structure.**
1. Introduction — one clear thesis sentence.
2. Body — two to three developed points, each with a concrete reason and a short example.
3. Counter-argument — one brief line acknowledging the opposing view and where it holds.
4. Conclusion — restate the thesis and add the one sentence that matters.

**How to plan.** About 5 minutes to plan, 10-12 minutes to write, 3 minutes to proof and fix. Under time pressure, the plan usually matters more than the individual points.

**Evaluation criteria.** Clarity of thesis, evidence and structure, grammar and punctuation, and the way the writer treats the opposing view. Sample essays are planned for the question phase.

**How to prepare.** Practise with random prompts — choose a topic, write the thesis first, outline around it, then write. Check every paragraph for a single idea; a paragraph with two clear points is a sign of two paragraphs.

**Common traps.** No thesis — a meandering middle that never reaches a position; evidence you cannot actually cite; long introductions; a story that is not an argument.`,
      },
    ],
  },
];
