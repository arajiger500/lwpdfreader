<script lang="ts">
  import Icon from './Icon.svelte';
  import { writingTool, type InkSettings, type InkTool } from '../lib/ink-types';
  import type { InkStatus, InkSession, LassoSelection } from '../lib/ink-session';
  let {
    session,
    settings,
    status,
    onChange,
    onUndo,
    onRedo,
    onRetry,
    whiteboard = false,
  }: {
    session: InkSession;
    settings: InkSettings;
    status: InkStatus;
    onChange: (s: InkSettings) => void;
    onUndo: () => void;
    onRedo: () => void;
    onRetry: () => void;
    whiteboard?: boolean;
  } = $props();
  const selection = $derived(session.selection);
  const placing = $derived(session.placingInk);
  const clipboard = $derived(session.clipboard);
  let copiedSelection = $state.raw<LassoSelection | null>(null);
  let options = $state(false);
  const tools: { id: InkTool; name: string; icon: string }[] = [
    { id: 'hand', name: 'Hand tool', icon: 'hand' },
    { id: 'text', name: 'Text highlight tool', icon: 'highlight' },
    { id: 'pen', name: 'Pen tool', icon: 'pen' },
    { id: 'marker', name: 'Freehand highlighter tool', icon: 'marker' },
    { id: 'eraser', name: 'Eraser tool', icon: 'eraser' },
    { id: 'lasso', name: 'Lasso tool', icon: 'lasso' },
  ];
  const palette = $derived(
    settings.tool === 'marker'
      ? ['#f5d742', '#88cd91', '#ef9fbb', '#83bde5', '#f3a454']
      : ['#222222', '#2856b6', '#c3463f', '#31774c'],
  );
  const pen = $derived(settings.tool === 'pen');
  const marker = $derived(settings.tool === 'marker');
  const eraser = $derived(settings.tool === 'eraser');
  const width = $derived(
    pen ? settings.penWidth : marker ? settings.markerWidth : settings.eraserSize,
  );
  const widths = $derived(pen ? [1, 2.2, 4] : marker ? [8, 16, 28] : [8, 18, 36]);
  const color = $derived(settings.tool === 'marker' ? settings.markerColor : settings.penColor);
  function patch(change: Partial<InkSettings>) {
    if (change.tool && change.tool !== settings.tool) {
      session.resetLasso();
      copiedSelection = null;
    }
    onChange({ ...settings, ...change });
  }
  function setWidth(value: number) {
    if (pen) patch({ penWidth: value });
    else if (marker) patch({ markerWidth: value });
    else patch({ eraserSize: value });
  }
  function setColor(c: string) {
    patch(settings.tool === 'marker' ? { markerColor: c } : { penColor: c });
  }
</script>

{#if settings.collapsed}<button
    class="ink-expand"
    aria-label="Show annotation tools"
    onclick={() => patch({ collapsed: false })}
    ><Icon name="pen" size={19} /><span>Annotate</span></button
  >
{:else}
  <div class="ink-toolbar-wrap">
    {#if options}<section class="ink-options" aria-label="Annotation tool settings">
        {#if settings.tool === 'eraser'}
          <label
            >Eraser mode<select
              aria-label="Eraser mode"
              value={settings.eraserMode}
              onchange={(e) =>
                patch({ eraserMode: e.currentTarget.value as InkSettings['eraserMode'] })}
              ><option value="precision">Precision · split strokes</option><option value="stroke"
                >Whole stroke</option
              ></select
            ></label
          >
          <label
            >Erase<select
              aria-label="Erase target"
              value={settings.eraserTarget}
              onchange={(e) =>
                patch({ eraserTarget: e.currentTarget.value as InkSettings['eraserTarget'] })}
              ><option value="both">Pen & marker</option><option value="pen">Pen only</option
              ><option value="marker">Marker only</option></select
            ></label
          >
          <label
            >Eraser size · {settings.eraserSize} pt<input
              aria-label="Eraser size"
              type="range"
              min="2"
              max="100"
              step="2"
              value={settings.eraserSize}
              oninput={(e) => patch({ eraserSize: Number(e.currentTarget.value) })}
            /></label
          >
        {:else if settings.tool === 'pen' || settings.tool === 'marker'}
          <label
            >Stroke width · {width} pt<input
              aria-label="Stroke width"
              type="range"
              min={marker ? 2 : 0.5}
              max={marker ? 80 : 40}
              step={marker ? 1 : 0.1}
              value={width}
              oninput={(e) => setWidth(Number(e.currentTarget.value))}
            /></label
          >
          <label>
            Stabilization
            <select
              aria-label="Stabilization"
              value={settings.stabilization}
              onchange={(e) =>
                patch({ stabilization: e.currentTarget.value as InkSettings['stabilization'] })}
            >
              <option value="off">Off</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
        {/if}
        <label class="ink-check"
          ><input
            type="checkbox"
            checked={settings.fingerDrawing}
            onchange={(e) => patch({ fingerDrawing: e.currentTarget.checked })}
          /> Draw with a finger</label
        >
      </section>{/if}
    <div class="ink-toolbar" role="toolbar" aria-label="Annotation tools" tabindex="-1">
      {#each tools.filter((tool) => !whiteboard || tool.id !== 'text') as tool}<button
          class:active={settings.tool === tool.id}
          aria-label={tool.name}
          aria-pressed={settings.tool === tool.id}
          title={tool.name}
          onclick={() => {
            patch({ tool: tool.id });
            options = false;
          }}><Icon name={tool.icon} size={21} /></button
        >{/each}
      <span class="toolbar-divider"></span>
      <button
        aria-label="Tool options"
        aria-expanded={options}
        class:active={options}
        onclick={() => (options = !options)}
        title="Tool options"><Icon name="settings" size={19} /></button
      >
      <button aria-label="Undo ink" disabled={!status.canUndo} onclick={onUndo}
        ><Icon name="undo" size={20} /></button
      ><button aria-label="Redo ink" disabled={!status.canRedo} onclick={onRedo}
        ><Icon name="redo" size={20} /></button
      >
      <button
        aria-label="Collapse annotation tools"
        onclick={() => {
          patch({ collapsed: true, tool: 'hand' });
          options = false;
        }}><Icon name="collapse" size={18} /></button
      >
    </div>
    {#if pen || marker || eraser}
      <div class="ink-quick-settings" role="group" aria-label="Quick tool settings">
        {#if pen}
          <select
            aria-label="Pen brush"
            value={settings.penBrush}
            onchange={(e) => patch({ penBrush: e.currentTarget.value as InkSettings['penBrush'] })}
          >
            <option value="fountain">Fountain</option>
            <option value="ballpoint">Ballpoint</option>
            <option value="brush">Brush</option>
          </select>
        {/if}
        {#if pen || marker}
          <div class="ink-palette" role="group" aria-label="Ink colors">
            {#each palette as c}
              <button
                type="button"
                aria-label={'Ink color ' + c}
                aria-pressed={color === c}
                class:chosen={color === c}
                style:--ink-color={c}
                onclick={() => setColor(c)}
              ></button>
            {/each}
            <label class="custom-ink-color" title="Custom ink color">
              <input
                type="color"
                aria-label="Custom ink color"
                value={color}
                oninput={(e) => setColor(e.currentTarget.value)}
              />
            </label>
          </div>
        {/if}
        <div class="ink-widths" role="group" aria-label="Quick sizes">
          {#each widths as size, i}
            <button
              aria-label={size + ' pt'}
              title={size + ' pt'}
              aria-pressed={width === size}
              onclick={() => setWidth(size)}
              ><span style:--tip-size={4 + i * 4 + 'px'}></span></button
            >
          {/each}
        </div>
      </div>
    {:else if settings.tool === 'lasso'}
      <div class="ink-quick-settings lasso-actions" role="group" aria-label="Lasso actions">
        {#if $placing}
          <span role="status">Tap where you want to paste</span>
          <button onclick={() => session.placingInk.set(false)}>Cancel</button>
        {:else}
          {#if $selection}
            <span role="status">{$selection.roots.size} selected</span>
            <button
              onclick={() => {
                session.copySelection();
                copiedSelection = $selection;
              }}
              ><Icon name="copy" size={16} />
              {copiedSelection === $selection ? 'Copied' : 'Copy'}</button
            >
            <button
              disabled={status.failed}
              onclick={() => {
                session.deleteSelection();
                copiedSelection = null;
              }}><Icon name="trash" size={16} /> Delete</button
            >
          {:else if !$clipboard.length}
            <span>Draw around the ink to select it</span>
          {/if}
          {#if $clipboard.length}
            <button
              disabled={status.failed}
              onclick={() => {
                copiedSelection = null;
                session.selection.set(null);
                session.placingInk.set(true);
              }}>Paste</button
            >
          {/if}
        {/if}
      </div>
    {/if}
    {#if status.failed}<button class="ink-save-indicator failed" onclick={onRetry}
        >{status.pending ? 'Ink not saved · Retry ink' : 'Ink unavailable · Retry ink'}</button
      >{:else if status.pending}<span class="ink-save-indicator" role="status"
        >Saving {status.pending} ink {status.pending === 1 ? 'action' : 'actions'}…</span
      >{:else if writingTool(settings.tool)}<span class="ink-save-indicator"
        >{settings.fingerDrawing ? 'Finger drawing on' : 'Pencil / mouse · Fingers scroll'}</span
      >{/if}
  </div>
{/if}
