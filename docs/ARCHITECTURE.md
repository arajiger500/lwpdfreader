# Architecture

The application has no server-side data path. Vite produces a static Svelte 5/TypeScript application; Workbox caches its same-origin runtime resources. User data is entirely separate from application caches.

## Boundaries

| Area                               | Responsibility                                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `App.svelte`, `Library.svelte`     | Startup, library import/removal, theme, backup commands, user-visible errors                         |
| `Reader.svelte`                    | Reading session, annotation mutation commands, save status, lifecycle progress flush                 |
| `Viewer.svelte`, `virtual.ts`      | Logical scroll space, page offsets, measured dimensions, bounded live window, navigation generations |
| `PdfPage.svelte`, `renderQueue.ts` | Canvas/text-layer rendering, cancellation, canvas release, normalized geometry projection            |
| `pdf.ts`, `hash.worker.ts`         | Local Blob range transport, PDF.js worker, outline resolution, incremental SHA-256 worker            |
| `storage.ts`                       | Versioned IndexedDB schema, transactions, separate Blob store, per-document annotation index         |
| `backup.ts`                        | Portable JSON schema, complete validation, atomic import/export snapshots                            |
| `progress.ts`                      | Serialized writes, 600 ms coalescing, retry state, prevention of stale failed writes                 |
| `core/src/lib.rs`, `core.ts`       | Rust geometry validation, canonical serialization, page grouping, geometry hit testing via WASM      |

## PDF lifecycle and memory

Import parses a document once for validation and page count. The same loaded document is handed into the reader. Reopen uses the persisted Blob. A custom `PDFDataRangeTransport` provides 256 KiB requested ranges rather than reading and transferring the entire file at startup. PDF.js may retain visited byte ranges; this is not constant total memory regardless of document size. Hashing reads 4 MiB chunks in a separate worker without duplicating the full file.

A numeric offset array describes all pages, initially using the first page’s dimensions. Only pages in the visible window and one nearby page on either side are mounted, capped at nine. Actual dimensions replace estimates when encountered. Anchor correction preserves the current page and relative offset when mixed page sizes are discovered. A navigation generation discards late anchor corrections after a newer explicit jump. Subpixel scroll rounding is accounted for.

At most two canvas/text render jobs run concurrently. Queued canceled jobs never start; active tasks are canceled on scale, rotation or window changes. Current page components mount before buffered pages. DPR is capped at two; each canvas is capped at 4,000,000 pixels and 4096 pixels per side. At very high zoom bitmap sharpness decreases while text geometry remains correct. PDF.js continuations yield to animation frames. Disposed canvases are set to zero size, text tasks are canceled and page resources are cleaned. Closing the reader destroys its loading task/worker after components unmount.

Scroll events coalesce into one update per animation frame. During jumps, offscreen neighbors wait until 120 ms after a nearby target renders (350 ms for distant jumps), manual scrolling or a two-second fallback. Annotation indexing is independent of scroll. Outline resolution starts after first-page initialization and does not block reading.

## Coordinate contract

Stored rectangles use **unrotated PDF crop-box coordinates normalized to [0,1], origin bottom-left**. Geometry includes x, y, width and height. PDF.js viewport transforms convert screen selection rectangles into PDF coordinates, accounting for crop origins, intrinsic rotation, additional view rotation and scale. Overlay projection uses the inverse operation. The text walker uses a single box per fully selected span and clips partial ranges to the line box. This avoids counting nested rectangles twice and removes excess WebKit font leading. The overlay has `pointer-events:none`, so text remains selectable.

Selected text provides a human-readable anchor along with page, content fingerprint and rectangles. Replacing the underlying PDF with edited content yields a different document ID; the release does not attempt fuzzy reanchoring across revisions.

TypeScript groups validated highlights by page once per annotation change. Tapping a highlighted page constructs a temporary Rust `AnnotationIndex` for that page only and frees it after hit testing. The Rust validator rejects malformed geometry, versions, colors, identity conflicts and excessive records. Canonical serialization has stable field order and document/page/ID ordering. DOM work, PDF viewport transformations and IDB orchestration stay in TypeScript.

## Persistence and recovery

IndexedDB version 2 preserves the original document metadata, Blob files, annotations and settings. The additive migration creates an ink store keyed by document, page and immutable stroke ID. Its page index loads only mounted pages and the document index supports scoped exports. Backup v2 includes ink and notebook recipes. Imports validate the entire envelope and use batches of 256 requests in one transaction. Existing v1 backups remain readable.

### Drawing and notebooks

Ink stores interleaved 16-bit normalized PDF coordinates and nib width in thousandths of the unrotated crop width. The SVG overlay uses the PDF.js viewport matrix, including intrinsic rotation and crop offset. Coalesced pointer events feed a frame-paced preview. Completed preview chunks stop changing after 128 points. Saved paths use quadratic interpolation, with equivalent cubic curves in PDF export. A stroke reaching 32,768 points is downsampled to make room for further input.

Drawing edits update mounted overlays optimistically. A serialized write queue retains failed changes and blocks normal exit and export until retry succeeds. A page that mounts during a write replays pending edits over its database snapshot. The last 80 drawing actions stay in memory for undo and redo.

The PDF generation worker is loaded on demand. Notebook pages reference one shared compressed paper stream. A v1 recipe uses a UUID, page count and paper type with deterministic PDF metadata. Opening a restored notebook verifies the regenerated SHA-256 before attaching the Blob. Preserve byte compatibility when changing the generator or pdf-lib version. Export draws ink and text highlights on a separate copy and stores Unicode notes as native PDF comments.

### Search

A debounced, cancellable scan requests text content from one page at a time. It retains up to 10,000 offsets and never mounts a page to inspect its text. The current result is projected onto the rendered text layer with a DOM range. Closing search releases the result list.

### Commit rules

All persistent mutations await transaction completion. Typed notes and highlights update their saved state after commit. Progress writes are serialized and coalesced without indefinite debounce starvation. Failed positions remain pending unless superseded; errors reach the UI. Notes save after 450 ms, blur and backgrounding. Progress additionally flushes on visibility changes, pagehide and document switching; unloading is not the sole persistence mechanism. Browser process termination may lose the final debounce interval or an uncommitted transaction; committed IDB transactions survive normal reloads.

Import fingerprints deduplicate binary-identical documents. A duplicate import retains existing annotations and progress. Removal atomically deletes file, metadata and annotations. Backups take a consistent read transaction snapshot. Restore validates the full envelope and every annotation through Rust before creating a transaction; identity/page-count conflicts abort all changes. Newer timestamps win for matching IDs. Missing PDF metadata is preserved as unavailable and reattached by matching SHA-256 on import. Tombstones are not exported, so merges can resurrect deletions. Multiple simultaneous editing tabs are unsupported; no cross-tab conflict protocol is implemented.

## Offline and updates

The build precaches all required JS, CSS, worker MJS, core WASM, PDF decoding WASM, CMaps, fonts and icons (~5.7 MiB in the drawing build). Fonts and maps are copied from the installed PDF.js package at npm postinstall for both dev and production. No CDN is used. Imported documents are never service-worker cache entries. No service-worker handler modifies IndexedDB. A waiting update is applied explicitly from the library, keeping it out of an active reading session. The original imported PDF is never modified.

Note editing uses a shared in-flight save promise that drains new edits arriving during a write. Closing the editor/sidebar, selecting another annotation, returning to the library and exporting a backup await that promise. A failed save keeps the editor and its draft open for retry. Intentional deletion cancels draft autosaving so an outstanding save cannot recreate a deleted annotation. This protects normal navigation; force termination still cannot guarantee the final uncommitted characters.

The page-number field maintains an editing draft separately from scroll-driven progress, and navigation controls wait until initial position restoration has completed. This prevents a late restore report from replacing a page number being typed.
