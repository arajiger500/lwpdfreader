<script lang="ts">
  import { onMount, untrack, tick } from 'svelte';
  import type { DocumentMeta } from '../lib/types';
  import { InkSession } from '../lib/inkSession.svelte';
  import InkLayer from './InkLayer.svelte';
  import InkTools from './InkTools.svelte';
  import Icon from './Icon.svelte';
  let { doc, onClose, page }: { doc: DocumentMeta; onClose: () => void; page?: number } = $props();
  let dialog: HTMLDialogElement;
  let pane: HTMLDivElement;
  let error = $state('');
  const ink = untrack(
    () => new InkSession(doc.id, () => (error = 'Drawing not saved. Check device storage.'), true),
  );
  let width = $state(0),
    height = $state(0),
    zoom = $state(1);
  const scale = $derived(Math.max(0.1, Math.min((width - 24) / 596, (height - 24) / 842)) * zoom);
  const viewport = $derived.by(() => {
    const k = scale;
    return {
      width: 596 * k,
      height: 842 * k,
      rotation: 0,
      transform: [k, 0, 0, -k, 0, 842 * k],
      convertToPdfPoint: (x: number, y: number): [number, number] => [x / k, 842 - y / k],
    };
  });
  async function resize(factor: number) {
    const x = (pane.scrollLeft + width / 2) / Math.max(width, viewport.width);
    const y = (pane.scrollTop + height / 2) / Math.max(height, viewport.height);
    zoom = Math.min(8, Math.max(1, factor));
    await tick();
    pane.scrollTo(x * viewport.width - width / 2, y * viewport.height - height / 2);
  }
  async function close() {
    if (await ink.flush()) {
      dialog.close();
      onClose();
    }
  }
  onMount(() => {
    dialog.showModal();
  });
</script>

<dialog
  bind:this={dialog}
  aria-label="Whiteboard"
  oncancel={(e) => {
    e.preventDefault();
    void close();
  }}
>
  <header>
    <button class="icon-button" aria-label="Close whiteboard" onclick={close}
      ><Icon name="back" /></button
    >
    <strong>{doc.board?.title}</strong>
    {#if page}<small>p. {page}</small>{/if}
    <button
      class="icon-button"
      aria-label="Zoom out whiteboard"
      disabled={zoom === 1}
      onclick={() => resize(zoom / 1.5)}><Icon name="minus" /></button
    >
    <button aria-label="Fit whiteboard" onclick={() => resize(1)}>{Math.round(zoom * 100)}%</button>
    <button
      class="icon-button"
      aria-label="Zoom in whiteboard"
      disabled={zoom === 8}
      onclick={() => resize(zoom * 1.5)}><Icon name="plus" /></button
    >
  </header>
  <InkTools {ink} onHistory={(redo) => ink.history(redo)} onDone={close} />
  {#if ink.failed}<div role="alert">
      {error}<button onclick={() => ink.flush()}>Retry</button>
    </div>{/if}
  <div class="pane" bind:this={pane} bind:clientWidth={width} bind:clientHeight={height}>
    <div
      class="surface"
      class:grid={doc.board?.paper === 'Grid'}
      class:dots={doc.board?.paper === 'Dotted'}
      style:width={viewport.width + 'px'}
      style:height={viewport.height + 'px'}
      style:background-size={18 * scale + 'px ' + 18 * scale + 'px'}
    >
      <InkLayer {ink} page={1} {viewport} box={[0, 0, 596, 842]} />
    </div>
  </div>
</dialog>

<style>
  dialog {
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 16px;
    width: min(1140px, 96vw);
    height: 94dvh;
    max-width: 100vw;
    max-height: 100dvh;
    background: var(--paper);
    color: var(--ink);
    overflow: hidden;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  dialog::backdrop {
    background: #0e1a17a3;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    border-bottom: 1px solid var(--line);
  }
  strong {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 15px;
  }
  .pane {
    flex: 1;
    overflow: auto;
    background: var(--reader);
    overscroll-behavior: contain;
    display: flex;
  }
  .surface {
    position: relative;
    flex: none;
    margin: auto;
    background: white;
    box-shadow: var(--shadow);
  }
  .grid {
    background-image:
      linear-gradient(#c4cfd6 1px, transparent 1px),
      linear-gradient(90deg, #c4cfd6 1px, transparent 1px);
  }
  .dots {
    background-image: radial-gradient(#91a5b2 1px, transparent 1px);
  }
  @media (max-width: 870px) {
    dialog {
      width: 100vw;
      height: 100dvh;
      border: none;
      border-radius: 0;
    }
    header {
      gap: 2px;
      padding: 3px;
    }
  }
</style>
