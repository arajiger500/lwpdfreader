# Performance evaluation

## Drawing release, December 29, 2026

The following comparisons used the same Linux machine, Chromium 156.0.8078.79, an 1180×820 viewport at DPR 1 and the same synthetic 1,500-page fixtures. [Raw runs](benchmarks/navigation.json) include each sample, the browser version, and file sizes.

### Direct navigation latency

| Fixture                   | Original median | Original p95 | Updated median | Updated p95 |
| ------------------------- | --------------: | -----------: | -------------: | ----------: |
| Vector and text, 1.05 MiB |         75.3 ms |     167.3 ms |        27.6 ms |     63.8 ms |
| Illustrated, 163 MiB      |        213.4 ms |     440.0 ms |       158.2 ms |    249.7 ms |

The timer starts at page-number form submission and stops when the requested page reports its canvas and text layer ready. This measures the reader’s work. It excludes Playwright input, initial file import, subsequent ink loading and physical screen presentation. Results use 80 measured jumps per version per fixture, with two warm-up jumps per run. Each run starts in a fresh context. The order was original, updated, updated, original. The median is pooled across the two runs and p95 uses nearest rank.

PDF.js now drives its own animation scheduling, with text extraction running alongside rasterization. Distant jumps wait for the target before requesting offscreen neighbors, allowing a 350 ms pause before buffering during repeated jumps. A manual scroll immediately restores the buffer. The benchmark pauses 160 ms between jumps, so its results characterize repeated jumping. Ordinary scrolling and single-page reading have different workloads. The illustrated PDF can still consume substantial native memory.

### Annotation workloads

Restoring 5,000 existing-format highlights took 7.915 s on the baseline and 2.923 s in the drawing build. Reopening the annotated document took 1.952 s and 1.263 s respectively. These are single Playwright scenario timings on the same machine. Renderer automation and host load contribute to the variation. Grouping database reads and writes into batches of 256 keeps the merge atomic.

In a separate test, 5,000 strokes of 16 points each were spread across 1,000 pages. Chromium restored them in 4.010 s and WebKit in 4.610 s. After jumping to page 1,000 and waiting for neighboring pages, only the ten strokes on pages 999 and 1,000 were mounted. A densely handwritten individual page can still be expensive. Ink is displayed with SVG, so drawing adds no PDF-sized canvas.

### Reproduction

Run two production previews on separate loopback ports using the original revision `f088ac6` on 4175 and the drawing revision `8a2b15a` on 3000. In the drawing checkout, run the following with Node 24.

```sh
npm run fixtures:heavy
LWPDF_BENCHMARK_FILE=large.pdf,heavy.pdf node scripts/benchmark-navigation.mjs http://127.0.0.1:4175 http://127.0.0.1:3000
npm run test:browser -- --grep '5,000'
```

The navigation script creates `navigation-results.json`. Use the same generated files for both versions. The tests below time Playwright operations end to end and use different endpoints, so compare measurements only within a method. Linux results cannot establish iPad frame rates, Pencil latency or battery use.

---

## Original release measurements

These are measurements from headless Chromium 156.0.8078.79 on a shared Linux Codex Cloud machine on 2026-11-15, at 1180×820 with DPR 1. They are not iPad Air/Safari results or a device performance guarantee. Raw records are in [benchmarks](benchmarks/).

## Method

The Playwright benchmark loads the production app, imports a PDF through the actual file input, waits for its canvas **and text layer**, returns to the library, reopens the local copy, and performs 40 distant page jumps. Latency runs from the automation action to a ready page layer and includes automation overhead. Zoom latency includes rebuilding the current canvas and text layer. No forced GC is used. Data comes from the real IndexedDB-backed reader and committed Rust WASM.

The vector/text fixture has 1,500 original pages and is 1,104,935 bytes. The heavier fixture has 1,500 pages and is 170,934,825 bytes (163.0 MiB), containing 64 unique deterministic 2048×2048 JPEG noise images reused across pages. Neither reproduces the full content complexity or image uniqueness of a real textbook. The heavy file is generated locally and excluded from Git.

## Measured results

| 1,500-page fixture     | Initial import → first page | Reopen local file | Median distant jump | Jump range (40 samples) | Zoom   | Live canvases |
| ---------------------- | --------------------------- | ----------------- | ------------------- | ----------------------- | ------ | ------------- |
| Vector/text, 1.05 MiB  | 2.431 s                     | 0.986 s           | 147 ms              | 95–507 ms               | 141 ms | 2–3           |
| Illustrated, 163.0 MiB | 8.750 s                     | 0.893 s           | 350 ms              | 156–646 ms              | 242 ms | 2–3           |

Initial import includes file selection, validation, full content hashing, IndexedDB persistence and first rendering. Reopen does not rehash or copy the entire document into a main-thread ArrayBuffer. These are single recorded runs with 40 navigation samples, not repeated device-level percentiles.

For the illustrated run, main JS heap samples ranged from 5.8 to 12.5 MiB. Aggregate browser RSS rose from 878 MiB to 1491 MiB, peaking at 1491 MiB; one second after closing the reader it was 1163 MiB. Growth was steep during initial unique image visits and flatter later. This is a short stress run and does not prove leak-free long sessions. The substantial native/process footprint remains a first-release limitation.

Restoring 5,000 highlights from a 1,532,637-byte JSON backup took 3.579 s; reopening the annotated file took 1.540 s; a distant jump took 247 ms. Only 200 annotation rows mount initially, with an explicit Show more control. Each visited benchmark page had five saved highlights.

The Rust WASM core validated and canonically serialized 10,000 annotations / 20,000 rectangles in a mean 65.11 ms over 20 iterations. Index construction took 28.30 ms and page lookup plus JSON serialization averaged 17.89 µs over 10,000 calls in Node v24.22.1. These are core-operation timings, not browser interaction timings.

The production build has ~99 kB of initial application JS (37 kB gzip), a separately loaded ~507 kB PDF engine (155 kB gzip), a local 1.33 MB worker, and a 190 kB core WASM binary (61 kB gzip). The offline shell including fonts/CMaps/decoders is about 5.25 MiB. Vite emits its standard large-chunk warning for the separately loaded PDF engine; TypeScript/Svelte checks report zero diagnostics.

Recorded application source revision: `0c6d346`. Raw JSON includes UTC timestamps and every sample. Screenshots are from the same original synthetic study fixture.

## Resource limits and practical limits

The mounted window is visible pages plus a nearby buffer, capped at nine canvases. A queue permits two simultaneous rendering/text jobs, prioritizes the current page, and skips canceled work. Each canvas is limited to 4,000,000 pixels, 4096 pixels per side and DPR 2; high zoom trades bitmap sharpness for memory safety. Unmounted canvases are zeroed, obsolete renders/text work canceled, page resources cleaned, and the entire loading task destroyed on document close. Mixed dimensions and rotations are accounted for in placeholders and per-page fit scales.

The canvas window is bounded; **total PDF memory is not constant**. PDF.js retains parsing data, visited byte ranges, and its own caches. Browser image/GPU resources, font caches, IndexedDB Blobs and allocators add memory outside the main JavaScript heap. The heavy run shows significant native/browser memory growth despite the low canvas count. This requires Safari profiling with actual textbooks before broad release; do not interpret a small JS heap as the whole application’s footprint.

`browserRssBytes` sums `/proc/<pid>/status` VmRSS across Chromium processes returned by CDP. It includes browser/GPU/utility/renderer overhead and can double-count shared mappings. It is an approximate process-level trend, not unique application memory or an iPad memory prediction. Main heap samples use Chromium’s `performance.memory`, excluding PDF worker heaps and native resources. Closing the reader is sampled one second later without forced GC; retained RSS is not by itself proof of a live-object leak or complete memory release.

## Reproduce

```sh
npm ci
npm run build
npm run test:browser
npm run fixtures:heavy
LWPDF_BENCHMARK_FILE=heavy.pdf npm run test:browser -- --grep 'large PDF benchmark' --output=test-results-heavy
npm run benchmark:core
```

Preserve `test-results/performance-*.json` before another full run clears that folder. Run performance scenarios sequentially and compare distributions on the same machine, fixture and viewport; the shared Cloud host adds variance. The core benchmark validates and canonicalizes 10,000 annotations / 20,000 rectangles (20 iterations), builds a page index once, and makes 10,000 batched page lookups. Its lookup measurements include returned JSON serialization and WASM boundary overhead.

## Next performance work

Profile Safari/PWA memory with 300–800 MB real textbooks, study the worker/native image-cache plateau and repeated document switching, then evaluate coordinated idle document cleanup or alternative file storage only against those measurements. Characterize touch scroll, selection handles, keyboard/viewport resizing, Pencil input and native pinch on actual iPad hardware. Extend stress tests to longer sessions and embedded CJK fonts, scanned/JPEG2000 diagrams and thousands of distinct images. Measure long drawing sessions and export peak memory on real tablets.
