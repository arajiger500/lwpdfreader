# LWPDFReader

[Türkçe kullanım kılavuzu](docs/KULLANIM.tr.md)

A private, offline-first PDF reader for iPad and modern desktop browsers. Import a PDF or start a notebook. Read, search, draw, and share an annotated copy while keeping your original file intact.

## Run from a fresh checkout

Use Node 24 (or Node >=22.13) and npm. Rust is **not required** for the frontend build: the tested WASM binary and generated bindings are committed.

```sh
npm ci
npm run dev
```

Open the printed local URL. `postinstall` copies PDF.js fonts, character maps and decoding WASM into `public/pdf`; nothing is fetched from a CDN. To check the installable, offline production application:

```sh
npm run build
npm run preview
```

Offline caching runs in production builds, not the development server. Use HTTPS when hosted; localhost is allowed for development. Wait for **Ready to read offline** before disconnecting for the first time.

## Use

- **New notebook** creates 1–200 blank, lined, grid or dotted pages. Notebooks open with the pen selected. Each notebook has an independent identity even with the same title and paper.
- **Draw** opens pen, highlighter and stroke eraser tools. The pen and highlighter each remember a color and thickness during the session. Tap the ruler for straight lines or hold Shift as you start drawing. Use the finger icon to ignore touch input while writing with a stylus. Choose the hand to scroll/select, or **Done** to return to reading.
- **Undo / redo** covers the last 80 drawing actions in this session, including multi-stroke eraser swipes. Use Ctrl/⌘ Z and Ctrl/⌘ Shift Z while the drawing tools are open.
- **Find in PDF** (Ctrl/⌘ F) searches selectable text. Enter and Shift Enter move between matches. Escape closes search. Results appear as pages are scanned, up to 10,000 matches. Scans without a text layer and handwriting are outside the search.
- **Export annotated PDF** in the document sidebar creates a separate file with vector ink and highlights. Written notes appear as a PDF comment per page in readers that support comments. Bookmarks and editable drawing data stay in the JSON backup. Export loads the entire PDF in a worker and may require substantial memory for large files. Cancel from the sidebar or return to the library.
- **Import PDF** opens the device file picker. A content SHA-256 ID prevents duplicate library entries and reconnects backups to reimported originals, even after renaming a file.
- Previous/next, page input, arrow keys and Page Up/Down navigate. Choose continuous or single-page mode, fit width/page, or a custom zoom. Browser-native pinch zoom is available on iPad; toolbar zoom changes the PDF layout. Rotate on wider screens. Focus mode hides the toolbars.
- Select text on **one page**, then choose a highlight color in the bottom toolbar. Multi-line selection is supported. For scanned pages, choose **Region**, drag an area, then return to normal scrolling. No OCR is performed.
- Tap an existing highlight, or find it in the sidebar, to recolor, delete or add a note. Notes save 450 ms after typing, on blur and on backgrounding. Failed note saves keep the editor open when leaving, so the draft can be retried. Saved annotation actions commit immediately to IndexedDB. Use the bookmark button to keep a page.
- Library **Export backup** saves all annotation metadata and reading positions; the sidebar exports the current document. **Restore backup** validates the complete file before one atomic merge. The most recently updated copy of a note or highlight wins. Stroke IDs prevent duplicate ink. Backups with drawings or notebooks use version 2. This release also accepts version 1.
- **Backups do not include PDF files.** Generated notebook paper is rebuilt from the backup when opened. Keep imported original PDFs separately. Restored documents without files appear in the library; import the same original PDF to reconnect them.
- Add to Home Screen in Safari’s Share menu to install. After the shell has cached and PDFs have imported, reading and annotations work offline.

## Data and privacy

All PDFs and study data stay in this origin’s IndexedDB. There are no accounts, backend, analytics, remote fonts or document uploads. File hashing and PDF parsing run in workers. The original PDF is immutable. The application only requests its same-origin application resources.

Persistent storage is requested where supported, but **iPadOS or the browser can still clear local data**. Use regular JSON backups and keep original PDFs. Private browsing and changing domains can prevent or isolate storage. A failed write is reported; do not dismiss a save error without correcting the cause or exporting what is available. Use one active reader tab per library; simultaneous editing across tabs is not coordinated in this release.

Updates wait for an explicit action from the library. Service-worker cache cleanup never touches IndexedDB.

## Verify

```sh
npm test                       # TypeScript + IndexedDB + real WASM validation
npm run check                  # strict TypeScript and Svelte diagnostics
npm run build                  # production + offline shell
npm run test:browser            # Chromium E2E against production preview
cargo test --manifest-path core/Cargo.toml --locked
```

Playwright defaults to `/usr/bin/chromium` in Codex Cloud. For Playwright’s bundled browser:

```sh
npx playwright install chromium
PLAYWRIGHT_CHROMIUM_EXECUTABLE='' npm run test:browser
```

Original synthetic PDFs are committed in `tests/fixtures`. Regenerate with `npm run fixtures`. No proprietary textbook is included. For the optional 163 MiB image-heavy stress fixture, run `npm run fixtures:heavy`; it is generated locally and excluded from Git. See [testing](docs/TESTING.md), [architecture](docs/ARCHITECTURE.md) and [performance](docs/PERFORMANCE.md).

## Rust / WASM development

Install rustup; `rust-toolchain.toml` pins Rust and the WASM target. Then:

```sh
cargo install wasm-pack --locked --version 0.13.1
npm run wasm:build
cargo test --manifest-path core/Cargo.toml --locked
npm test
npm run build
```

Commit changes in `src/wasm` with their Rust source. `wasm-bindgen` is pinned in `core/Cargo.toml`; Cargo dependencies are locked. `wasm-opt` is disabled to avoid an implicit platform-specific binary download; LLVM size optimization and LTO remain enabled. CI rebuilds the artifacts and checks for drift. Build from the repository root.

## Deploy to Vercel

Import this GitHub repository, choose Vite, set Node 24, install with `npm ci`, build with `npm run build`, and publish `dist`. `vercel.json` includes the static output and cache headers. No secrets, server functions, database or Rust toolchain are required. Deploy at the domain root; path-prefix hosting is not configured. Keep the same production origin to retain access to existing local libraries. Preview deployment origins have separate storage.

## Current limits

Real iPad hardware, Safari touch selection handles, Pencil gestures, app termination and iPadOS storage eviction require the [manual acceptance procedure](docs/TESTING.md). Linux Chromium results are not iPad performance claims. Browser-native pinch magnifies the whole view; toolbar zoom refits the document. There is no OCR, handwriting recognition, pressure-sensitive width, password entry or form editing. Existing PDF annotations render as part of PDF.js output but are not editable here. JSON backup merging is additive: importing an older backup can restore previously deleted annotations. Text selection is restricted to one page with explicit feedback.

Large real textbooks can be much more expensive than the synthetic benchmark. Canvas allocation is bounded; PDF.js still retains document parsing data and visited range bytes. Extreme diagrams, unusual embedded fonts and damaged files can remain costly. See performance notes before making hardware claims.

## License

MIT for application and Rust source. PDF.js is Apache-2.0; its extracted text-layer stylesheet and runtime resources retain upstream notices. See [third-party notices](THIRD_PARTY_NOTICES.md).

## Preview

![Pen, marker and notes on the study fixture](docs/screenshots/drawing.png)

![Notebook creation with four paper styles](docs/screenshots/notebook.png)
