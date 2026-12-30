<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageViewport } from 'pdfjs-dist';
  import { UNIT, MAX_POINTS, widths, inkPath, type Stroke } from '../lib/ink';
  import type { InkSession } from '../lib/inkSession.svelte';

  let {
    ink,
    page,
    viewport,
    box,
  }: {
    ink: InkSession;
    page: number;
    viewport: Pick<
      PageViewport,
      'rotation' | 'height' | 'width' | 'transform' | 'convertToPdfPoint'
    >;
    box: number[];
  } = $props();
  let layer: SVGSVGElement;
  const strokes = $derived(ink.pages.get(page));
  const active = $derived(ink.tool !== 'hand' && !!strokes);
  const aspect = $derived((box[3] - box[1]) / (box[2] - box[0]));
  const transform = $derived(
    'matrix(' +
      viewport.transform.join(' ') +
      ') translate(' +
      box[0] +
      ' ' +
      box[1] +
      ') scale(' +
      (box[2] - box[0]) / UNIT +
      ')',
  );
  const radius = $derived(
    (9 * UNIT) / (viewport.rotation % 180 ? viewport.height : viewport.width),
  );
  let pointer: number | undefined;
  let bounds: DOMRect;
  let draft = $state.raw<Stroke>();
  let straight = false;
  let segments = $state.raw<string[]>([]);
  let segmentStart = 0;
  let preview = $state('');
  let frame = 0;
  let erased = $state.raw(new Set<string>());
  let lastX = 0,
    lastY = 0;

  onMount(() => {
    const release = ink.mount(page);
    return () => {
      cancelAnimationFrame(frame);
      release();
    };
  });

  function start(e: PointerEvent) {
    if (
      !active ||
      (ink.ignoreTouch && e.pointerType === 'touch') ||
      pointer !== undefined ||
      !e.isPrimary ||
      e.button !== 0 ||
      ink.failed
    )
      return;
    e.preventDefault();
    layer.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    bounds = layer.getBoundingClientRect();
    lastX = e.clientX;
    lastY = e.clientY;
    if (ink.tool === 'pen' || ink.tool === 'marker') {
      const brush = ink.tool;
      straight = ink.straight || e.shiftKey;
      draft = {
        page,
        documentId: ink.documentId,
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        brush,
        color: ink[brush].color,
        width: widths[brush][ink[brush].size],
        points: [],
      };
    }
    sample(e);
  }
  function sample(e: PointerEvent) {
    if (!draft) {
      // Sample between sparse pointer events so a quick swipe still catches thin lines.
      const count = Math.max(1, Math.ceil(Math.hypot(e.clientX - lastX, e.clientY - lastY) / 8));
      for (let i = 1; i <= count; i++) {
        const hit = document.elementFromPoint(
          lastX + ((e.clientX - lastX) * i) / count,
          lastY + ((e.clientY - lastY) * i) / count,
        );
        const id = hit?.getAttribute('data-erase');
        if (id && layer.contains(hit) && !erased.has(id)) erased = new Set(erased).add(id);
      }
    } else {
      const points = draft.points;
      if (points.length && Math.hypot(e.clientX - lastX, e.clientY - lastY) < 0.7) return;
      if (straight && points.length > 2) points.length = 2;
      if (points.length >= MAX_POINTS * 2) {
        // Keep a very long uninterrupted gesture within the portable stroke limit.
        for (let i = 0; i < MAX_POINTS; i += 2) {
          points[i] = points[2 * i];
          points[i + 1] = points[2 * i + 1];
        }
        points.length = MAX_POINTS;
        segments = [];
        segmentStart = 0;
      }
      const [x, y] = viewport.convertToPdfPoint(e.clientX - bounds.left, e.clientY - bounds.top);
      const quantize = (value: number) => Math.round(UNIT * Math.max(0, Math.min(1, value)));
      points.push(
        quantize((x - box[0]) / (box[2] - box[0])),
        quantize((y - box[1]) / (box[3] - box[1])),
      );
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!draft) return;
          // Freeze completed preview chunks. Frame cost depends on new input, not stroke length.
          while (points.length - segmentStart > 256) {
            segments = [
              ...segments,
              inkPath(points.slice(segmentStart, segmentStart + 256), aspect),
            ];
            segmentStart += 254;
          }
          preview = inkPath(points.slice(segmentStart), aspect);
        });
    }
    lastX = e.clientX;
    lastY = e.clientY;
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) return;
    if (draft) for (const p of e.getCoalescedEvents?.() ?? []) sample(p);
    sample(e);
  }
  function finish(e: PointerEvent, save: boolean) {
    if (pointer !== e.pointerId) return;
    if (save) {
      sample(e);
      if (draft) ink.commit([draft], true);
      else if (strokes)
        ink.commit(
          strokes.filter((s) => erased.has(s.id)),
          false,
        );
    }
    pointer = undefined;
    draft = undefined;
    preview = '';
    segments = [];
    segmentStart = 0;
    erased = new Set();
    cancelAnimationFrame(frame);
    frame = 0;
  }
</script>

<svg
  bind:this={layer}
  class="ink-layer"
  class:active
  aria-hidden="true"
  onpointerdown={start}
  onpointermove={move}
  onpointerup={(e) => finish(e, true)}
  onpointercancel={(e) => finish(e, false)}
  onlostpointercapture={(e) => finish(e, false)}
>
  <g {transform} fill="none" stroke-linecap="round" stroke-linejoin="round">
    {#each strokes ?? [] as s (s.id)}
      {@const path = inkPath(s.points, aspect)}
      {#if !erased.has(s.id)}
        <path
          data-stroke={s.id}
          d={path}
          stroke={s.importedStyle?.color ?? s.color}
          stroke-width={((s.importedStyle?.width ?? s.width) * UNIT) / 1000}
          opacity={s.importedStyle?.opacity ?? (s.brush === 'marker' ? 0.43 : 1)}
          pointer-events="none"
        />
        {#if ink.tool === 'eraser'}
          <path
            data-erase={s.id}
            d={path}
            stroke="transparent"
            stroke-width={((s.importedStyle?.width ?? s.width) * UNIT) / 1000 + 2 * radius}
            pointer-events="stroke"
          />
        {/if}
      {/if}
    {/each}
    {#if draft && preview}
      <g
        stroke={draft.color}
        stroke-width={(draft.width * UNIT) / 1000}
        opacity={draft.brush === 'marker' ? 0.43 : 1}
      >
        {#each segments as segment}<path d={segment} />{/each}
        <path d={preview} />
      </g>
    {/if}
  </g>
</svg>

<style>
  .ink-layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 4;
    pointer-events: none;
  }
  .active {
    pointer-events: auto;
    touch-action: none;
    cursor: crosshair;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
</style>
