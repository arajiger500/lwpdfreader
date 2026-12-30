<script lang="ts">
  import type { InkSession } from '../lib/inkSession.svelte';
  import { palettes, type Tool } from '../lib/ink';
  import Icon from './Icon.svelte';
  let {
    ink,
    onDone,
    onHistory,
  }: { ink: InkSession; onDone: () => void; onHistory: (redo: boolean) => void } = $props();
  const tools: Record<Tool, string> = {
    hand: 'Pan and select',
    pen: 'Pen',
    marker: 'Highlighter',
    eraser: 'Stroke eraser',
  };
  const brush = $derived(ink.tool === 'pen' || ink.tool === 'marker' ? ink.tool : null);
  let toolbar: HTMLDivElement;
  function keys(e: KeyboardEvent) {
    if (document.querySelector('dialog[open]') && !toolbar.closest('dialog')) return;
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    )
      return;
    if (e.key === 'Escape') onDone();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      onHistory(e.shiftKey);
    }
  }
</script>

<svelte:window onkeydown={keys} />
<div bind:this={toolbar} class="ink-tools" role="group" aria-label="Drawing tools">
  <div class="tool-group">
    {#each Object.entries(tools) as [id, label]}
      <button
        class="icon-button"
        class:chosen={ink.tool === id}
        aria-pressed={ink.tool === id}
        aria-label={label}
        title={label}
        onclick={() => (ink.tool = id as Tool)}><Icon name={id} /></button
      >
    {/each}
    <button
      class="icon-button"
      class:chosen={ink.straight}
      aria-pressed={ink.straight}
      aria-label="Straight lines"
      title="Straight lines"
      onclick={() => (ink.straight = !ink.straight)}><Icon name="ruler" /></button
    >
    <button
      class="icon-button"
      class:chosen={ink.ignoreTouch}
      aria-pressed={ink.ignoreTouch}
      aria-label="Ignore finger input"
      title="Ignore finger input"
      onclick={() => (ink.ignoreTouch = !ink.ignoreTouch)}><Icon name="touch" /></button
    >
  </div>
  <div class="brush">
    {#if brush}
      {@const settings = ink[brush]}
      {#each Object.entries(palettes[brush]) as [name, color]}
        <button
          class="color"
          aria-label={name + ' ink'}
          title={name}
          aria-pressed={settings.color === color}
          onclick={() => (settings.color = color)}
        >
          <span style:background={color}></span>
        </button>
      {/each}
      <span class="toolbar-divider"></span>
      {#each ['Fine', 'Medium', 'Broad'] as label, i}
        <button
          class="weight"
          class:active={settings.size === i}
          aria-pressed={settings.size === i}
          aria-label={label + ' stroke'}
          title={label}
          onclick={() => (settings.size = i)}
        >
          <span style:width={5 + 4 * i + 'px'}></span>
        </button>
      {/each}
    {:else}
      <small
        >{ink.tool === 'hand'
          ? 'Scroll or select text'
          : 'Drag over ink to erase whole strokes'}</small
      >
    {/if}
  </div>
  <div class="tool-group">
    <button
      class="icon-button"
      aria-label="Undo drawing"
      title="Undo drawing (Ctrl/⌘ Z)"
      disabled={!ink.canUndo}
      onclick={() => onHistory(false)}><Icon name="undo" /></button
    >
    <button
      class="icon-button"
      aria-label="Redo drawing"
      title="Redo drawing (Ctrl/⌘ Shift Z)"
      disabled={!ink.canRedo}
      onclick={() => onHistory(true)}><Icon name="redo" /></button
    >
    <button class="done" onclick={onDone}>Done</button>
  </div>
</div>

<style>
  .ink-tools,
  .brush {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .ink-tools {
    padding: 3px 14px;
    background: var(--paper);
    border-bottom: 1px solid var(--line);
    gap: 4px;
  }
  .brush {
    justify-content: center;
    min-height: 42px;
  }
  button {
    border-radius: 9px;
  }
  .chosen,
  .chosen:not(:disabled):hover {
    color: var(--paper);
    background: var(--accent);
  }
  .color,
  .weight {
    width: 40px;
    height: 40px;
    display: grid;
    place-items: center;
  }
  .color span,
  .weight span {
    display: block;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--ink);
    width: 21px;
  }
  .color[aria-pressed='true'] span {
    outline: 2px solid var(--ink);
    outline-offset: 3px;
  }
  .active {
    background: var(--hover);
  }
  .done {
    height: 40px;
    color: var(--accent);
    font-size: 14px;
    font-weight: 600;
    padding: 0 12px;
  }
  small {
    color: var(--muted);
    font-size: 12px;
  }
  @media (max-width: 810px) {
    .ink-tools {
      flex-wrap: wrap;
      gap: 0;
      padding: 3px 6px;
    }
    .brush {
      order: 3;
      width: 100%;
      border-top: 1px solid var(--line);
    }
    .icon-button,
    .weight,
    .color {
      width: clamp(34px, 11vw, 44px);
    }
    .done {
      padding: 0 7px;
    }
  }
  @media (max-width: 429px) {
    .icon-button {
      width: calc((100vw - 81px) / 8);
      padding: 3px;
    }
    .done {
      padding: 0 4px;
      font-size: 13px;
    }
  }
</style>
