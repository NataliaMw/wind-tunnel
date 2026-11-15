# Fonts

Two families, both under the SIL Open Font License 1.1, served from this folder. No CDN, no other family on the page.

| File | Family | Designer | Source | Version | Licence text |
| --- | --- | --- | --- | --- | --- |
| `newsreader-latin-opsz-normal.woff2` | Newsreader, variable, optical size and weight axes, latin subset | Production Type | npm `@fontsource-variable/newsreader` through jsDelivr | 5.3.0 | `Newsreader-OFL.txt` |
| `newsreader-latin-opsz-italic.woff2` | Newsreader Italic, same axes | Production Type | same package | 5.3.0 | `Newsreader-OFL.txt` |
| `ibm-plex-mono-latin-400-normal.woff2` | IBM Plex Mono Regular, latin subset | IBM, Bold Monday | npm `@fontsource/ibm-plex-mono` through jsDelivr | 5.3.0 | `IBMPlexMono-OFL.txt` |
| `ibm-plex-mono-latin-500-normal.woff2` | IBM Plex Mono Medium, latin subset | IBM, Bold Monday | same package | 5.3.0 | `IBMPlexMono-OFL.txt` |

The upstream projects are github.com/productiontype/Newsreader and github.com/IBM/plex. Both packages declare `OFL-1.1` in their package.json. The four files were downloaded again on 2026-11-14 and their SHA-256 hashes match the files in this folder.

The licence texts in this folder are the ones the project authors ship. Check them against the upstream repositories before you publish.

Use: Newsreader is for someone speaking (title, captions, labels, footnote, the judge's quoted fragment). IBM Plex Mono is for data (ticks, figure numbers, visitor ids, turns, hashes, spend, the run source mark).

Subset note: the files carry the latin range only, which covers the English and Spanish text on the page.
