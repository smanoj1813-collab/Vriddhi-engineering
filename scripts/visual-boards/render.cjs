// render.cjs — build the SVG for one visual-learning board record and render it
// to PNG with @resvg/resvg-js. Deterministic: the same record + fonts always
// produce the same pixels. No randomness, no clock, no network.
//
// Usage:
//   node render.cjs --record <enriched.json> --png <out.png> \
//     --fonts <dir-with-poppins-400.ttf, poppins-700.ttf, kalam-700.ttf>
//     --logo <path to transparent logo PNG> [--icons-dir <lucide icons dir>]
//
// The record is the *enriched* record produced by generate.py (font sizes and
// wrapped lines already computed). This file stays a pure builder/renderer.

const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const CANVAS_W = 1600;
const CANVAS_H = 900;

function parseArgs(argv) {
  const args = { iconsDir: null };
  for (let i = 2; i < argv.length; i += 2) {
    args[argv[i].replace(/^--/, '')] = argv[i + 1];
  }
  return args;
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Load a lucide icon (stroke-based, 24x24 viewBox) as a nested <svg> element
// with the icon's stroke colour replaced. Colour comes from the caller.
function iconSvg(name, x, y, size, stroke, iconsDir) {
  const raw = fs.readFileSync(path.join(iconsDir, name + '.svg'), 'utf8');
  const body = raw.replace(/<!--.*?-->/s, '').trim();
  const openTag = body.match(/<svg[^>]*>/)[0]
    .replace(/<svg([^>]*?)\s*>/, (m, attrs) => {
      const cleaned = attrs
        .replace(/stroke="currentColor"/g, `stroke="${stroke}"`)
        .replace(/width="24"/g, `width="${size}"`)
        .replace(/height="24"/g, `height="${size}"`)
        .replace(/class="[^"]*"/g, '');
      return `<svg${cleaned}>`;
    });
  const svg = body.replace(/<svg[^>]*>/, openTag).replace(/<\/svg>/, '</svg>');
  return `<g transform="translate(${x},${y})">${svg}</g>`;
}

// One stage in the build pipeline. Number bubble + label + sub-caption.
function stageCard(x, y, w, h, stage, index, accent) {
  const bubble = 40;
  const bx = x + w / 2 - bubble / 2;
  const bxY = y + 14;
  const labelY = y + 78;
  const captionY = y + h - 18;
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="#ffffff" stroke="#e3e1d9" stroke-width="1.5"/>
    <circle cx="${x + w / 2}" cy="${bxY + bubble / 2}" r="${bubble / 2}" fill="${accent}"/>
    <text x="${x + w / 2}" y="${bxY + bubble / 2 + 7}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="22" fill="#ffffff">${index + 1}</text>
    <text x="${x + w / 2}" y="${labelY}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="${stage.labelSize}" fill="#0f172a">${esc(stage.label)}</text>
    <text x="${x + w / 2}" y="${captionY}" text-anchor="middle" font-family="Poppins" font-weight="400" font-size="${stage.subSize || 13.5}" fill="#64748b">${esc(stage.sub)}</text>
  `;
}

// Connector arrow between adjacent stage cards.
function arrow(x, y, gapW, accent) {
  const cx = x + gapW / 2;
  return `
    <line x1="${x + 6}" y1="${y}" x2="${x + gapW - 10}" y2="${y}" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
    <polygon points="${x + gapW - 8},${y} ${x + gapW - 18},${y - 7} ${x + gapW - 18},${y + 7}" fill="${accent}"/>
  `;
}

// One subtopic/example card across the bottom half.
function exampleCard(x, y, w, h, card, index) {
  const bubble = 26;
  const lines = card.descLines || [card.desc];
  const descSize = card.descSize || 15;
  const lineH = descSize + 4.5;
  let descEls = '';
  let ty = y + 68;
  for (const line of lines) {
    descEls += `<text x="${x + 22}" y="${ty}" font-family="Poppins" font-weight="400" font-size="${descSize}" fill="#475569">${esc(line)}</text>\n`;
    ty += lineH;
  }
  const title = card.title || '';
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="#ffffff" stroke="#e3e1d9" stroke-width="1.5"/>
    <rect x="${x}" y="${y}" width="5" height="${h}" rx="2.5" fill="#0f766e"/>
    <circle cx="${x + 34}" cy="${y + 32}" r="${bubble / 2}" fill="#f0ede6"/>
    <text x="${x + 34}" y="${y + 32 + 6}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="15" fill="#0f172a">${index + 1}</text>
    <text x="${x + 56}" y="${y + 40}" font-family="Poppins" font-weight="700" font-size="${card.titleSize || 18.5}" fill="#0f172a">${esc(title)}</text>
    <line x1="${x + 20}" y1="${y + 52}" x2="${x + w - 20}" y2="${y + 52}" stroke="#ecebe4" stroke-width="1.5"/>
    ${descEls}
  `;
}

function buildSvg(record, iconsDir, logoPath) {
  const accent = '#0f766e'; // teal-700
  const ink = '#0f172a';
  const sub = '#475569';
  const numPill = '#e7f2ef';

  const L = 54; // left margin
  const R = CANVAS_W - 54;
  const logoY = 40;

  // ── Header band ──────────────────────────────────────────────
  // Brand logo (transparent PNG) top-left, two icon tiles top-right.
  const icons = (record.icons || []).slice(0, 2);
  const iconTile = 62;
  const iconGap = 22;
  const iconX = (i) => CANVAS_W - 54 - ((icons.length - 1 - i) * (iconTile + iconGap) + iconTile);
  const iconEls = icons
    .map((name, i) => {
      const tileX = iconX(i);
      const cx = tileX + iconTile / 2;
      const cy = 40 + iconTile / 2;
      return `
        <circle cx="${cx}" cy="${cy}" r="${iconTile / 2}" fill="${accent}"/>
        ${iconSvg(name, cx - 19, cy - 19, 38, '#ffffff', iconsDir)}
      `;
    })
    .join('\n');

  const header = `
    <image href="${logoPath}" x="${L}" y="${logoY + 8}" width="300" height="102"/>
    ${iconEls}
    <line x1="${L}" y1="${logoY + 122}" x2="${R}" y2="${logoY + 122}" stroke="#e5e3da" stroke-width="1.5"/>
  `;

  // ── Banner: kicker, title, subtitle ──────────────────────────
  const kickerY = logoY + 168;
  const titleY = logoY + 214;
  const subtitleY = logoY + 256;

  const banner = `
    <text x="${L}" y="${kickerY}" font-family="Poppins" font-weight="700" font-size="19" fill="${accent}">${esc(record.kicker)}</text>
    <text x="${L}" y="${titleY}" font-family="Poppins" font-weight="700" font-size="${record.titleSize}" fill="${ink}">${esc(record.title)}</text>
    <text x="${L}" y="${subtitleY}" font-family="Poppins" font-weight="400" font-size="${record.subtitleSize}" fill="${sub}">${esc(record.subtitle)}</text>
  `;

  // ── Flow row: stage cards + arrows ───────────────────────────
  const flowY = logoY + 292;
  const flowH = 158;
  const n = record.stages.length;
  const gaps = n - 1;
  const gap = 36;
  const cardW = (R - L - gaps * gap) / n;
  const flowEls = [];
  record.stages.forEach((stage, i) => {
    const x = L + i * (cardW + gap);
    flowEls.push(stageCard(x, flowY, cardW, flowH, stage, i, accent));
    if (i < n - 1) flowEls.push(arrow(x + cardW, flowY + flowH / 2, gap, accent));
  });
  const flow = flowEls.join('\n');

  // ── Four example/subtopic cards ──────────────────────────────
  const exY = flowY + flowH + 34;
  const exH = 168;
  const exGap = 18;
  const exW = (R - L - (record.cards.length - 1) * exGap) / record.cards.length;
  const exEls = record.cards
    .map((card, i) => exampleCard(L + i * (exW + exGap), exY, exW, exH, card, i))
    .join('\n');

  // ── Exam-tip strip (handwritten) ─────────────────────────────
  const tipY = exY + exH + 26;
  const tip = `
    <line x1="${L}" y1="${tipY}" x2="${R}" y2="${tipY}" stroke="#e5e3da" stroke-width="1.5"/>
    <text x="${L}" y="${tipY + 42}" font-family="Kalam" font-weight="700" font-size="${record.examTipSize}" fill="#334155">${esc('Exam tip — ' + record.examTip)}</text>
  `;

  // ── Footer ────────────────────────────────────────────────────
  const footerY = CANVAS_H - 30;
  const footer = `
    <text x="${L}" y="${footerY}" font-family="Poppins" font-weight="400" font-size="12.5" fill="#94a3b8">${esc(record.caption)}</text>
    <text x="${R}" y="${footerY}" text-anchor="end" font-family="Poppins" font-weight="700" font-size="12.5" fill="#94a3b8">${esc(record.footerTag)}</text>
  `;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_W}" height="${CANVAS_H}" viewBox="0 0 ${CANVAS_W} ${CANVAS_H}">
  <rect width="${CANVAS_W}" height="${CANVAS_H}" fill="#fcfbf7"/>
  <rect x="0" y="0" width="${CANVAS_W}" height="6" fill="${accent}"/>
  ${header}
  ${banner}
  ${flow}
  ${exEls}
  ${tip}
  ${footer}
</svg>`;
}

function main() {
  const args = parseArgs(process.argv);
  if (!args.record || !args.png || !args.fonts || !args.logo) {
    console.error('Usage: node render.cjs --record <json> --png <out.png> --fonts <dir> --logo <png> [--icons-dir <dir>]');
    process.exit(1);
  }
  const record = JSON.parse(fs.readFileSync(args.record, 'utf8'));
  const iconsDir = args['icons-dir'] || path.join(__dirname, 'node_modules', 'lucide-static', 'icons');
  const svg = buildSvg(record, iconsDir, args.logo);
  const fonts = ['poppins-400.ttf', 'poppins-700.ttf', 'kalam-700.ttf'].map((f) => path.join(args.fonts, f));
  for (const f of fonts) {
    if (!fs.existsSync(f)) {
      console.error(`Missing font: ${f} — run scripts/visual-boards/generate.py first (it materializes fonts).`);
      process.exit(1);
    }
  }
  const resvg = new Resvg(svg, {
    font: { loadSystemFonts: false, fontFiles: fonts, defaultFontSize: 14 },
    background: '#fcfbf7',
    logLevel: 'error',
  });
  const png = resvg.render().asPng();
  fs.mkdirSync(path.dirname(args.png), { recursive: true });
  fs.writeFileSync(args.png, png);
  console.log(`rendered ${args.png} (${png.length} bytes)`);
}

main();
