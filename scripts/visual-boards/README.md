# Deterministic Visual-Learning Boards

This pipeline generates the single **Visual Learning** board for one Prep topic per
record. It is deterministic by construction: the same batch JSON + the same fonts +
the same lucide icons always produce the same WebP. Nothing here calls an AI, a
clock, or the network at render time — a board is a build artifact.

## Layout

```
scripts/visual-boards/
├── generate.py        driver — validate, fit text (Pillow), call the renderer, write the draft
├── render.cjs         SVG builder + @resvg/resvg-js renderer (1600x900 canvas)
├── batches/*.json     one record per topic (the content input)
├── fonts/             materialized TrueType fonts (gitignored — see below)
├── node_modules/      pipeline-local deps (gitignored)
├── requirements.txt   Python deps (pillow, fonttools, brotli)
└── README.md          this file
```

Drafts land in `docs/prep-visuals/drafts/<batch>/<topicId>.webp` (gitignored).
The **published** asset is `src/assets/prep-images/<topicId>.webp` (committed) —
that is the only copy the app reads. Publishing is a separate, explicit step
(`--publish`) so a draft is always reviewed before it is promoted.

## How to run

One-time setup per machine:

```bash
# Python side (venv recommended)
python3 -m venv .venv
.venv/bin/pip install -r scripts/visual-boards/requirements.txt

# Node side (scoped to this pipeline, not the app)
cd scripts/visual-boards && npm install
```

Then, from the repo root:

```bash
# Drafts (creates docs/prep-visuals/drafts/<batch>/<topicId>.webp)
.venv/bin/python scripts/visual-boards/generate.py --batch batches/cse-m1.json

# Optional: also copy the draft to src/assets/prep-images/<topicId>.webp
.venv/bin/python scripts/visual-boards/generate.py --batch batches/cse-m1.json --publish
```

The first run also materializes fonts: `@fontsource/poppins` (400/700) and
`@fontsource/kalam` (700) are installed as woff2 by npm; `generate.py` converts
them to plain TrueType (`f.flavor = None` before `save()` — resvg rejects the
WOFF2 flavor) and caches them in `scripts/visual-boards/fonts/` (gitignored).
`--force` rebuilds them.

## Record schema (one object per topic in `topics[]`)

| Field | Notes |
| --- | --- |
| `topicId` | lowercase slug, unique in the batch, e.g. `cse-c-m1-foundations-program-structure` |
| `title` | big headline (Poppins 700) |
| `kicker` | small uppercase line (Poppins 700, teal) — e.g. `CSE · 1ST YEAR · SEM 1 · MODULE 1 · BPOPS103` |
| `subtitle` | one line under the title (Poppins 400) |
| `icons` | 1-2 lucide icon names (see `node_modules/lucide-static/icons/*.svg`) |
| `stages` | 2-6 `{label, sub}` pipeline stages with drawn arrows between them |
| `cards` | 2-6 `{title, desc}` example cards (the subtopics) — desc wraps to max 3 lines |
| `examTip` | handwritten exam tip in Kalam 700 (one line, auto-fit) |
| `caption` | small footer-left line |
| `footerTag` | small footer-right tag |

Unsupported glyphs are rejected at validation time, not silently rendered —
the Poppins/Kalam latin subsets have no `→`, `✓`, `≤`/`≥`. Draw flow arrows as
SVG shapes (the renderer does); write `no more than` / `max` for `≤`; use a
lucide icon for `✓`.

All text sizes/wrapping are measured with Pillow and fitted so the board cannot
silently overflow the canvas.

## Determinism & review

- Same record + same fonts + same icons → same WebP. No clock, no AI, no network.
- Review the draft under `docs/prep-visuals/drafts/` before `--publish`.
- The published WebP is the only artifact that ships; it is read by
  `PREP_IMAGE_URLS` in `src/modules/prep/prepPublicShared.tsx` and rendered by
  `src/modules/prep/PrepFigure.tsx`. The existing explanation markdown is never
  touched or removed by this pipeline.

## Brand

- Paper `#fcfbf7`, brand teal `#0f766e`, ink `#0f172a`, sub-ink `#475569`/`#64748b`.
- Logo: `brand/logo/png/vriddhi-logo-horizontal-transparent@1600.png` (transparent PNG, composited onto the paper).

> Known limitation: the renderer takes the logo via an absolute path (works on
> Linux/WSL — this pipeline is built for the sandbox). On Windows, keep fonts
> and logo paths POSIX-style or run via WSL.
