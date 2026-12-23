# Receipt fonts

The worker embeds these unmodified WOFF2 files in receipt HTML before printing with Chromium. The Latin and Latin Extended subsets cover English names and transliteration. The Devanagari subset includes the Indian rupee sign (U+20B9). Weights 400 and 700 provide regular and bold text.

| Family | Google Fonts version | Source archive | Files under `files/` | License |
| --- | --- | --- | --- | --- |
| Noto Sans | v42 | [@fontsource/noto-sans 5.3.1](https://registry.npmjs.org/@fontsource/noto-sans/-/noto-sans-5.3.1.tgz) | `noto-sans-latin-*.woff2` (Latin and Latin Extended, normal style) | [SIL OFL 1.1](LICENSE-Noto-Sans.txt) |
| Noto Sans Devanagari | v33 | [@fontsource/noto-sans-devanagari 5.3.2](https://registry.npmjs.org/@fontsource/noto-sans-devanagari/-/noto-sans-devanagari-5.3.2.tgz) | `noto-sans-devanagari-devanagari-*.woff2` (normal style) | [SIL OFL 1.1](LICENSE-Noto-Sans-Devanagari.txt) |

Each package includes the upstream version in `metadata.json` and the applicable copyright and license in `LICENSE`. Run `shasum -a 256 -c SHA256SUMS` from this directory to check every bundled source file.
