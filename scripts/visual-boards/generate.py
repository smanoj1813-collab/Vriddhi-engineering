#!/usr/bin/env python3
"""Deterministic visual-learning board pipeline for Prep content.

One batch JSON file in scripts/visual-boards/batches/ contains one record per
topic. This driver:

  1. validates each record (topicId slug, title, kicker, subtitle, stages,
     example cards, exam tip, lucide icon names, unsupported codepoints);
  2. materializes the fonts once (@fontsource/poppins 400/700 +
     @fontsource/kalam 700 are convert-to-TTF from the installed woff2
     files — the conversion is deterministic and happens lazily on first run);
  3. measures every text line with Pillow and fits font sizes / wraps lines to
     the 1600x900 canvas, so the board cannot silently overflow;
  4. invokes render.cjs (Node + @resvg/resvg-js) to build the SVG and render
     the PNG;
  5. converts the PNG to lossless WebP via Pillow and writes the draft
     docs/prep-visuals/drafts/<batch>/<topicId>.webp.

The published asset is src/assets/prep-images/<topicId>.webp — that is a
separate, explicit step (--publish) so a draft is always reviewed before it
is promoted. Nothing here ever deletes or overwrites the existing explanation.

Usage:
  python generate.py --batch batches/cse-m1.json            # all records, drafts
  python generate.py --batch batches/cse-m1.json --publish # also copy to src/assets
  python generate.py --batch batches/cse-m1.json --force    # rebuild fonts + PNG
"""

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

# ── Repo layout ──────────────────────────────────────────────────────────────
SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
FONTS_DIR = SCRIPT_DIR / "fonts"
NODE_MODULES = SCRIPT_DIR / "node_modules"
LOGO_PATH = REPO_ROOT / "brand" / "logo" / "png" / "vriddhi-logo-horizontal-transparent@1600.png"
DEFAULT_OUT = REPO_ROOT / "docs" / "prep-visuals" / "drafts"
PUBLISH_DIR = REPO_ROOT / "src" / "assets" / "prep-images"
CANVAS_W, CANVAS_H = 1600, 900

# Characters the Poppins/Kalam latin subsets do not carry (verified against the
# installed fonts) — text is rejected, not silently tofu'd.
UNSUPPORTED = {
    "→": "use en-dash / slash instead",
    "✓": "use a lucide icon instead",
    "≤": "use 'no more than' / 'max'",
    "≥": "use 'at least'",
}

def ttf_family(path):
    from fontTools.ttLib import TTFont

    font = TTFont(path)
    for nid in (1, 16):
        try:
            name = font["name"].getDebugName(nid)
            if name:
                return name
        except Exception:
            pass
    return None


def materialize_fonts(force=False):
    """Convert the @fontsource woff2 files to plain TTF (resvg rejects WOFF2).

    Idempotent: skips already-materialized fonts unless force=True. Requires
    python brotli + fonttools (see requirements.txt).
    """
    try:
        from fontTools.ttLib import TTFont
    except ImportError as exc:
        raise SystemExit(
            "fonttools is missing for the Python in this venv. "
            "Install the pipeline requirements: pip install -r scripts/visual-boards/requirements.txt"
        ) from exc

    jobs = {
        "poppins-400.ttf": "@fontsource/poppins/files/poppins-latin-400-normal.woff2",
        "poppins-700.ttf": "@fontsource/poppins/files/poppins-latin-700-normal.woff2",
        "kalam-700.ttf": "@fontsource/kalam/files/kalam-latin-700-normal.woff2",
    }
    FONTS_DIR.mkdir(exist_ok=True)
    for dst, rel in jobs.items():
        target = FONTS_DIR / dst
        src = NODE_MODULES / rel
        if target.exists() and not force:
            continue
        if not src.exists():
            raise SystemExit(
                f"Font source not found: {src}\n"
                "Install the pipeline dependencies first: "
                "cd scripts/visual-boards && npm install"
            )
        font = TTFont(str(src))
        font.flavor = None  # force plain TrueType for resvg's fontdb
        font.save(str(target))
        if ttf_family(str(target)) is None:
            raise SystemExit(f"Converted font {target.name} has no family name; refusing to use it.")
    return FONTS_DIR


def require_deps():
    missing = []
    if not (NODE_MODULES / "@resvg" / "resvg-js").exists():
        missing.append("@resvg/resvg-js")
    if not (NODE_MODULES / "lucide-static").exists():
        missing.append("lucide-static")
    if missing:
        raise SystemExit(
            "Missing pipeline dependencies in scripts/visual-boards/node_modules: "
            + ", ".join(missing)
            + "\nInstall them: cd scripts/visual-boards && npm install"
        )
    if not LOGO_PATH.exists():
        raise SystemExit(f"Brand logo not found: {LOGO_PATH}")


def available_icons():
    icons_dir = NODE_MODULES / "lucide-static" / "icons"
    return {p.stem for p in icons_dir.glob("*.svg")}


def validate_record(rec, seen):
    problems = []
    if not isinstance(rec, dict):
        return ["record is not an object"]
    topic_id = rec.get("topicId", "")
    if not isinstance(topic_id, str) or not topic_id:
        problems.append("topicId is required")
    elif not (topic_id == topic_id.lower() and " " not in topic_id and "/" not in topic_id):
        problems.append(f"topicId must be a lowercase slug: {topic_id!r}")
    elif topic_id in seen:
        problems.append(f"duplicate topicId {topic_id!r} in batch")
    for key in ("title", "kicker", "subtitle", "examTip", "footerTag", "caption"):
        value = rec.get(key)
        if not isinstance(value, str) or not value.strip():
            problems.append(f"{key} is required")
    for key in ("stages", "cards"):
        items = rec.get(key)
        if not isinstance(items, list) or not (2 <= len(items) <= 6):
            problems.append(f"{key} must be a list of 2-6 items")
            continue
        for i, item in enumerate(items):
            if not isinstance(item, dict) or not str(item.get("label" if key == "stages" else "title", "")).strip():
                problems.append(f"{key}[{i}] needs a label")
            if key == "stages" and not str(item.get("sub", "")).strip():
                problems.append(f"{key}[{i}] needs a sub caption")
            if key == "cards" and not str(item.get("desc", "")).strip():
                problems.append(f"{key}[{i}] needs a desc")
    icons = rec.get("icons")
    if not isinstance(icons, list) or not (1 <= len(icons) <= 2):
        problems.append("icons must be a list of 1-2 lucide icon names")
    else:
        known = available_icons()
        for name in icons:
            if name not in known:
                problems.append(f"unknown lucide icon {name!r} (see scripts/visual-boards/node_modules/lucide-static/icons)")
    # Unsupported glyphs — rejected, not silently rendered as tofu.
    check_keys = ("title", "kicker", "subtitle", "examTip", "caption", "footerTag")
    for key in check_keys:
        value = rec.get(key, "")
        for ch in value:
            if ch in UNSUPPORTED:
                problems.append(f"{key} uses '{ch}' ({UNSUPPORTED[ch]})")
    for key in ("stages", "cards"):
        for i, item in enumerate(rec.get(key) or []):
            if isinstance(item, dict):
                for sub_key in ("label", "title", "sub", "desc"):
                    value = item.get(sub_key, "")
                    if isinstance(value, str):
                        for ch in value:
                            if ch in UNSUPPORTED:
                                problems.append(f"{key}[{i}].{sub_key} uses '{ch}' ({UNSUPPORTED[ch]})")
    if problems:
        return problems
    seen.add(topic_id)
    return []


# ── Text fitting (deterministic, Pillow-measured) ─────────────────────────────

def measure(font_path, text, size):
    from PIL import ImageFont

    font = ImageFont.truetype(str(font_path), size)
    return font.getlength(text)


def fit_size(font_path, text, start, max_width, min_size, step=1):
    size = start
    while size > min_size and measure(font_path, text, size) > max_width:
        size -= step
    return size


def wrap_text(font_path, text, size, max_width, max_lines):
    """Word-wrap to max_lines; returns (lines, fits)."""
    words = text.split()
    lines, cur = [], ""
    consumed = 0
    for word in words:
        candidate = (cur + " " + word).strip()
        if measure(font_path, candidate, size) <= max_width:
            cur = candidate
            continue
        if cur:
            lines.append(cur)
            consumed += len(cur.split())
            cur = word
        else:
            lines.append(word)
            consumed += 1
            cur = ""
        if len(lines) >= max_lines:
            break
    if cur and len(lines) < max_lines:
        lines.append(cur)
        consumed += len(cur.split())
    # Any word left unconsumed means its words were silently dropped; report
    # the record as unfitting so the caller shortens the copy instead of
    # rendering a truncated sentence with no warning.
    fits = (
        len(lines) <= max_lines
        and all(measure(font_path, line, size) <= max_width for line in lines)
        and consumed == len(words)
    )
    return lines, fits


# ── Record enrichment ────────────────────────────────────────────────────────

def enrich_record(rec, fonts_dir):
    """Measure text and attach fitted font sizes / wrapped lines to the record."""
    from PIL import ImageFont  # noqa: F401  (import here so the module loads without PIL)

    poppins400 = fonts_dir / "poppins-400.ttf"
    poppins700 = fonts_dir / "poppins-700.ttf"
    kalam700 = fonts_dir / "kalam-700.ttf"

    margin = 54
    title_max = CANVAS_W - 2 * margin - 130  # icons occupy the top-right corner
    subtitle_max = CANVAS_W - 2 * margin
    gap = 36
    n = len(rec["stages"])
    card_w = (CANVAS_W - 2 * margin - (n - 1) * gap) / n
    ex_gap = 18
    c = len(rec["cards"])
    ex_w = (CANVAS_W - 2 * margin - (c - 1) * ex_gap) / c
    card_title_max = ex_w - 58  # number bubble + text start
    desc_max = ex_w - 44

    rec["titleSize"] = fit_size(poppins700, rec["title"], 58, title_max, 40)
    rec["subtitleSize"] = fit_size(poppins400, rec["subtitle"], 26, subtitle_max, 15)
    rec["examTipSize"] = fit_size(kalam700, "Exam tip — " + rec["examTip"], 30, CANVAS_W - 2 * margin, 19)

    for stage in rec["stages"]:
        stage["labelSize"] = fit_size(poppins700, stage["label"], 21, card_w - 30, 13)
        stage["subSize"] = fit_size(poppins400, stage["sub"], 13.5, card_w - 30, 10)

    for card in rec["cards"]:
        title_size = fit_size(poppins700, card["title"], 18.5, card_title_max, 11.5)
        card["titleSize"] = title_size
        lines, fits, desc_size = None, False, 15
        for size in (15, 13.5, 12.5):
            lines, fits = wrap_text(poppins400, card["desc"], size, desc_max, 3)
            if fits:
                desc_size = size
                break
        if not fits:
            raise SystemExit(
                f"[{rec.get('topicId', '?')}] card “{card['title']}” desc does not fit 3 lines; shorten the copy."
            )
        card["descLines"] = lines
        card["descSize"] = desc_size

    return rec


# ── Main ──────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Deterministic visual-learning board pipeline.")
    parser.add_argument("--batch", required=True, help="batch JSON file (see batches/cse-m1.json)")
    parser.add_argument(
        "--out",
        default=None,
        help="draft output directory (default: docs/prep-visuals/drafts/<batch-stem>)",
    )
    parser.add_argument(
        "--publish",
        action="store_true",
        help="also copy the draft to src/assets/prep-images/<topicId>.webp (source of truth)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="rebuild the materialized fonts (default: keep existing)",
    )
    parser.add_argument("--no-png", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()

    batch_arg = Path(args.batch)
    candidates = [batch_arg, SCRIPT_DIR / args.batch]
    batch_path = next((c for c in candidates if c.exists()), candidates[0])
    if not batch_path.exists():
        raise SystemExit(f"Batch file not found: {arg := args.batch!r} (looked in {candidates[0]} and {candidates[1]})")
    batch = json.loads(batch_path.read_text(encoding="utf8"))
    records = batch.get("topics") if isinstance(batch, dict) else None
    if not isinstance(records, list) or not records:
        raise SystemExit(
            "Batch file must be an object with a \"topics\" array (one record per topic)."
        )

    require_deps()
    fonts_dir = materialize_fonts(force=args.force)
    out_dir = Path(args.out) if args.out else DEFAULT_OUT / batch_path.stem

    seen = set()
    problems = []
    for i, rec in enumerate(records):
        rec_problems = validate_record(rec, seen)
        if rec_problems:
            problems.append((f"topicId={rec.get('topicId', '?') if isinstance(rec, dict) else '?'}", rec_problems))
    if problems:
        for label, errs in problems:
            print(f"  FAIL {label}:", file=sys.stderr)
            for e in errs:
                print(f"    - {e}", file=sys.stderr)
        raise SystemExit("Validation failed — fix the batch record(s) before rendering.")

    out_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir = out_dir / ".tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    node = shutil.which("node")
    if not node:
        raise SystemExit("node is not on PATH — install Node.js 22+ to run the renderer.")

    pngs = []
    for rec in records:
        enriched = enrich_record(dict(rec), fonts_dir)
        tmp_record = tmp_dir / f"{rec['topicId']}.enriched.json"
        tmp_record.write_text(json.dumps(enriched, indent=2, ensure_ascii=False), encoding="utf8")
        tmp_png = tmp_dir / f"{rec['topicId']}.png"
        subprocess.run(
            [
                node,
                str(SCRIPT_DIR / "render.cjs"),
                "--record",
                str(tmp_record),
                "--png",
                str(tmp_png),
                "--fonts",
                str(fonts_dir),
                "--logo",
                str(LOGO_PATH),
                "--icons-dir",
                str(NODE_MODULES / "lucide-static" / "icons"),
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        from PIL import Image

        webp_path = out_dir / f"{rec['topicId']}.webp"
        with Image.open(tmp_png) as png_img:
            if png_img.mode != "RGB":
                png_img = png_img.convert("RGB")
            png_img.save(webp_path, format="WEBP", lossless=True, method=6)
        pngs.append((rec["topicId"], webp_path))

    shutil.rmtree(tmp_dir, ignore_errors=True)

    print(f"\nRendered {len(pngs)} board(s):")
    for topic_id, webp_path in pngs:
        size_kb = webp_path.stat().st_size / 1024
        print(f"  {topic_id}  ->  {webp_path.relative_to(REPO_ROOT)}  ({size_kb:.0f} KB)")

    if args.publish:
        PUBLISH_DIR.mkdir(parents=True, exist_ok=True)
        for topic_id, webp_path in pngs:
            dest = PUBLISH_DIR / f"{topic_id}.webp"
            shutil.copyfile(webp_path, dest)
            print(f"  published {dest.relative_to(REPO_ROOT)}")
        print("\nRegistry: add the asset to PREP_IMAGE_URLS in src/modules/prep/prepPublicShared.tsx")
        print("  (import the .webp once at the top, then map the topicId -> URL)")

    print("\nReview the drafts before publishing — nothing is deployed by this step.")
    print("Drafts live under docs/prep-visuals/drafts/ (gitignored); the published asset")
    print("lives in src/assets/prep-images/ (committed).")


if __name__ == "__main__":
    main()
