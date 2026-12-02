# Marketing & brand binaries — external storage

The generated decks, print PDFs and oversized concept renders are **not tracked
in Git**. They live in Google Drive, in a folder shared with the repository
maintainers:

> **Vriddhi brand & marketing kit v1**
> https://drive.google.com/drive/folders/1RN9LKUJP7qdx5ET05oAFQxkHEkRkPgeN

Everything in that folder was uploaded from this repository and verified by
downloading it back and comparing SHA-256 digests — the hashes below are the
hashes of the bytes that were verified, not of a local intermediate.

## What is stored there

| Drive file | Drive id | SHA-256 |
| --- | --- | --- |
| `vriddhi-brand-and-marketing-kit-v1.zip` (17,637,175 B, 15 entries) | `1b-r5NPvYFjLt3g4qeQIMV9nmPpe-ieBF` | `9ec6c0cb97272c9ca0b43502a8868cbed6be92c9f5af38ce815090affddcbed8` |
| `vriddhi-primary-lockup.png` (3,583,890 B) | `1jQ-iDANP3XGrsTDYYr-EkT6wIb0prdUv` | `1e79e21aee059c61285608c4c57b5aa285e08d163154a0aa38bca4d4d22103df` |
| `vriddhi-mark-hero-light.png` (585,381 B) | `1MHnNH-4p_AP5rQlhuuxGCkBpK-DIK3ji` | `5b11eeb31268a1705b6b6e2ef76bd675d10abd402970d435593fbd39d17349e6` |

The zip contains, at its root:

```
Vriddhi_Booklet.pdf          Vriddhi_Pitch_Deck.pptx
Vriddhi_Booklet_KN.pdf       Vriddhi_Pitch_Deck_KN.pptx
Vriddhi_Brochure.pdf         Vriddhi_Marketing_Kit.zip
Vriddhi_Brochure_KN.pdf      fonts/NotoSansKannada-{Bold,Regular,SemiBold,VF}.ttf
brand-concept-renders/vriddhi-primary-lockup.png
brand-concept-renders/vriddhi-mark-hero-light.png
```

`vriddhi-primary-lockup.png` restores to `brand/logo/concepts/` and
`vriddhi-mark-hero-light.png` to `brand/hero/` — those are the paths
`brand/tools/extract-hero.mjs` and the deck/PDF builders read.

Individual file digests, for spot-checking an extracted copy:

```
1c6e54eb30fd8a791e2c288c24d217dc65edded65b1e8154332763a7d241eeea  Vriddhi_Booklet.pdf
49771acfb33c8aee176235db451111c8216d881775c0a1df8fd303db5ed4a75f  Vriddhi_Booklet_KN.pdf
97266318fa8922b1f27d8844ecab8b79d888eba5cb5c47d0aaefb86a8dee4718  Vriddhi_Brochure.pdf
2a8a958149b75822c9d574434c4703dbedd9369a91871f095cb315a027414461  Vriddhi_Brochure_KN.pdf
7373d14c5cc5f98825388729342fd09fbeaee50fab70e2ac53dcfec9175cdb45  Vriddhi_Pitch_Deck.pptx
3af874f7f20b31bf89af8b7109b84f43e79579aaa42f71f42ba12264f20b6ddb  Vriddhi_Pitch_Deck_KN.pptx
f553fa58f3f0ede722fb06534df24f78faa868fa7551d4a7f58528fdcdbe4693  Vriddhi_Marketing_Kit.zip
ff08a56b352146a0d1c370fd6540020c20b46dcc92833efccce7399732764a6b  fonts/NotoSansKannada-Bold.ttf
faf737abd47c69ad7237f57830ec28c508d8adeb5395cbffbd753f04fd9976b2  fonts/NotoSansKannada-Regular.ttf
fde51f3c86b44893eeec7cd31dc2c5d511309b78f291b54c93d9331b2e347e72  fonts/NotoSansKannada-SemiBold.ttf
cca4f3b3a8cb12fb261f1b43baf5d2f7f59d90fe123d41f0065ed3a183997ec9  fonts/NotoSansKannada-VF.ttf
```

## Restoring before a build

The builders in this directory read `marketing/fonts/` and
`brand/hero/vriddhi-mark-hero-light.png` / `brand/logo/concepts/`. Restore both
from Drive first:

```bash
# 1. Download vriddhi-brand-and-marketing-kit-v1.zip from the Drive folder above
#    (or: gh-free download via the Drive web UI — the sandbox cannot reach
#    drive.google.com, so this step runs on a normal workstation).
# 2. Verify it before extracting anything:
sha256sum vriddhi-brand-and-marketing-kit-v1.zip
#    must print 9ec6c0cb97272c9ca0b43502a8868cbed6be92c9f5af38ce815090affddcbed8

# 3. Restore into the tree
unzip vriddhi-brand-and-marketing-kit-v1.zip -d /tmp/vriddhi-kit
cp /tmp/vriddhi-kit/Vriddhi_* /tmp/vriddhi-kit/fonts/*.ttf marketing/
cp -r /tmp/vriddhi-kit/fonts marketing/fonts
mkdir -p brand/logo/concepts
cp /tmp/vriddhi-kit/brand-concept-renders/vriddhi-primary-lockup.png brand/logo/concepts/
cp /tmp/vriddhi-kit/brand-concept-renders/vriddhi-mark-hero-light.png brand/hero/

# 4. Regenerate instead, if you prefer the builders
cd marketing && /path/to/python build_pitch_deck.py
```

After restoring, `git status` will show the binaries as untracked. **Do not
commit them back** — the ignore rules in `.gitignore` keep them out, and this
file is the durable reference.

## Why the split

- `brand/logo/svg/` and `brand/logo/png/` stay in Git: they are small, and they
  are the canonical exports referenced by print and partner workflows.
- `public/brand/hero/vriddhi-mark-hero-light@600.png`, `public/icons/` and
  `src/shared/components/VriddhiLogo.tsx` stay in Git: they are runtime assets
  served by the app and built into `dist/`.
- `brand/tools/build-brand.mjs` and `brand/tools/extract-hero.mjs` stay in Git:
  they regenerate every stored render from geometry, so nothing here is
  irrecoverable.
- The decks, print PDFs, fonts and the two multi-megabyte concept renders are
  bulky build outputs; they are reproducible and now stored externally.
