<script lang="ts">
  import { onMount } from 'svelte';
  import { findInPdf, matchLimit, type Match } from '../lib/find';
  import type { PDFDocumentProxy } from '../lib/pdf';
  import Icon from './Icon.svelte';
  let {
    pdf,
    onPick,
    onClose,
  }: { pdf: PDFDocumentProxy; onPick: (hit: Match | null) => void; onClose: () => void } = $props();
  let input: HTMLInputElement;
  let query = $state('');
  let controller: AbortController | undefined;
  let hits = $state.raw<Match[]>([]);
  let current = $state(-1);
  let scanned = $state(0);
  let failed = $state(0);
  let running = $state(false);
  let timer: ReturnType<typeof setTimeout>;
  const status = $derived(
    hits.length
      ? current + 1 + ' / ' + hits.length + (hits.length === matchLimit ? '+' : '')
      : running
        ? 'Searching…'
        : scanned
          ? 'No matches'
          : '',
  );
  function reset() {
    clearTimeout(timer);
    controller?.abort();
    running = false;
    scanned = failed = 0;
    current = -1;
    hits = [];
    onPick(null);
  }
  function change() {
    reset();
    if (query.trim()) timer = setTimeout(search, 350);
  }
  function search() {
    if (!query.trim()) return;
    clearTimeout(timer);
    controller = new AbortController();
    const signal = controller.signal;
    running = true;
    const matches: Match[] = [];
    void findInPdf(pdf, query, signal, (page, items, error) => {
      if (error) failed++;
      matches.push(...items);
      if (
        (current < 0 && matches.length) ||
        page % 10 === 0 ||
        page === pdf.numPages ||
        matches.length === matchLimit
      ) {
        scanned = page;
        hits = matches.slice();
        if (current < 0 && hits.length) step(1);
      }
    }).finally(() => {
      if (!signal.aborted) running = false;
    });
  }
  function step(direction: number) {
    if (!hits.length) return;
    current = (current + direction + hits.length) % hits.length;
    onPick(hits[current]);
  }
  export function select() {
    input.select();
    input.focus();
  }
  onMount(() => {
    select();
    return () => {
      clearTimeout(timer);
      controller?.abort();
    };
  });
</script>

<div class="find-bar" role="search">
  <Icon name="search" size={18} />
  <input
    type="search"
    bind:this={input}
    bind:value={query}
    maxlength="200"
    oninput={() => queueMicrotask(change)}
    aria-label="Find text in PDF"
    placeholder="Find in PDF"
    onkeydown={(e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        if (hits.length) step(e.shiftKey ? -1 : 1);
        else if (!running) search();
      }
    }}
  />
  <span aria-live="polite">{status}</span>
  <button
    class="icon-button"
    aria-label="Previous match"
    disabled={!hits.length}
    onclick={() => step(-1)}><Icon name="back" /></button
  >
  <button
    class="icon-button"
    aria-label="Next match"
    disabled={!hits.length}
    onclick={() => step(1)}><Icon name="next" /></button
  >
  <button class="icon-button" aria-label="Close search" onclick={onClose}
    ><Icon name="close" size={18} /></button
  >
  {#if running}<progress aria-label="Pages searched" value={scanned} max={pdf.numPages}
    ></progress>{/if}
</div>
{#if failed}<small>Could not search {failed} pages.</small>{/if}

<style>
  .find-bar {
    display: flex;
    align-items: center;
    padding: 0 12px;
    gap: 5px;
    min-height: 46px;
    position: relative;
    background: var(--paper);
    border-bottom: 1px solid var(--line);
  }
  input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: none;
    font-size: 15px;
    padding: 6px;
  }
  input:focus {
    outline: 0;
  }
  span,
  small {
    font-size: 12px;
    color: var(--muted);
  }
  progress {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 100%;
    height: 3px;
    accent-color: var(--accent);
  }
  @media (max-width: 480px) {
    .find-bar {
      padding-inline: 6px;
      gap: 1px;
    }
    .icon-button {
      width: 33px;
    }
    span {
      font-size: 10px;
    }
  }
</style>
