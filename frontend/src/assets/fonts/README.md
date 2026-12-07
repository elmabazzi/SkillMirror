# Brand fonts (self-hosted)

The website loads its fonts from these files only: no Google Fonts or other external font service, so a visitor's browser contacts no third party to show the text. `src/styles/fonts.css` declares them; Vite adds a content hash to each file name at build time, so browsers can cache them for a long time.

All three fonts are licensed under the **SIL Open Font License 1.1** (the `*-OFL.txt` files next to them). None of the licences declares a Reserved Font Name, so the subset files below may keep their names. The copyright and licence records are kept inside every file.

| File | Font, version | Weights (variable) | Characters |
|---|---|---|---|
| `manrope-latin.woff2` | Manrope 4.505 | 600–800 | Latin |
| `manrope-cyrillic.woff2` | Manrope 4.505 | 600–800 | Cyrillic |
| `inter-latin.woff2` | Inter 4.001 (optical size fixed at 14, Inter's text design) | 400–700 | Latin |
| `inter-cyrillic.woff2` | Inter 4.001 (optical size 14) | 400–700 | Cyrillic |
| `jetbrains-mono-latin.woff2` | JetBrains Mono 2.211 | 400–700 | Latin (code only) |

**Sources:**
- Inter: `InterVariable.ttf` from the official release `Inter-4.1.zip` (github.com/rsms/inter/releases).
- Manrope: `ofl/manrope/Manrope[wght].ttf` in github.com/google/fonts.
- JetBrains Mono: `ofl/jetbrainsmono/JetBrainsMono[wght].ttf` in github.com/google/fonts.

**Character sets** (the `unicode-range` values in `fonts.css` must match):
- **Latin:** `U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2190-2193, U+2212, U+2215, U+FEFF, U+FFFD`
  - covers English and Albanian (ë, ç), punctuation (– — … · §) and the arrows the site uses (→ ↓)
- **Cyrillic:** `U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116`
  - covers Macedonian (ѓ, ќ, ѕ, љ, њ, џ)
  - a browser downloads the Cyrillic files only when a page shows Cyrillic text

**How the files were made** (fontTools 4.69 with brotli, run outside the project):
1. **Subset** each source font to one character set with `fontTools.subset`.
   - Options: `layout_features=["*"]`, which keeps every OpenType feature, including Inter's `cv05`, `cv08` and `zero`; `name_IDs=["*"]`; and `notdef_outline=True`.
2. **Limit the weight axis** to the range in the table with `fontTools.varLib.instancer`.
   - For Inter, also fix the optical-size axis at 14.
3. **Save** as WOFF2.

To add a character set or a weight, repeat these steps from the same sources. Then update this table, the `unicode-range` in `fonts.css` and the brand book (§6).
