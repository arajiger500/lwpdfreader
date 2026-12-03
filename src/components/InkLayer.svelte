<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { InkFilter } from '../lib/ink-filter';
  import { InkEraser } from '../lib/core';
  import type { InkSession, InkPageState } from '../lib/ink-session';
  import {
    writingTool,
    strokeOrder,
    type InkSettings,
    type InkPoint,
    type Stroke,
  } from '../lib/ink-types';
  import {
    inkPoint,
    centerPath,
    roundedStrokePath,
    penOutline,
    groupStrokes,
    type InkViewport,
  } from '../lib/ink-geometry';
  import { lassoRoots } from '../lib/ink-selection';
  import InkStroke from './InkStroke.svelte';
  let {
    session,
    page,
    viewport,
    box,
    settings,
    onError,
    visibleStrokes,
    eraserStrokes,
  }: {
    session: InkSession;
    page: number;
    viewport: InkViewport;
    box: number[];
    settings: InkSettings;
    onError: (e: unknown) => void;
    visibleStrokes?: (strokes: Stroke[]) => Stroke[];
    eraserStrokes?: (strokes: Stroke[], whole: boolean) => Stroke[];
  } = $props();
  const lassoSelection = $derived(session.selection);
  const placingInk = $derived(session.placingInk);
  let pageData = $state.raw<InkPageState>({ strokes: [], loaded: false, error: null });
  let preview = $state.raw<Stroke[] | null>(null);
  let svg: SVGSVGElement,
    draft: SVGGElement,
    markerDraft: SVGGElement,
    markerPath: SVGPathElement,
    markerDot: SVGCircleElement,
    path: SVGPathElement,
    dot: SVGCircleElement,
    cursor: SVGCircleElement,
    lassoDraft: SVGPathElement;
  let pointer: number | null = null,
    pointerType = '',
    points: InkPoint[] = [],
    capturedSettings: InkSettings;
  let erase: InkEraser | undefined;
  let eraseBatch: InkPoint[] = [],
    base: Stroke[] = [];
  let replacements: { id: string; segments: InkPoint[][] }[] = [];
  const liveChunkSize = 192;
  const liveChunks: SVGPathElement[] = [];
  let renderedPoints = 0;
  let previousErase = '';
  let frame = 0,
    startTime = 0,
    rootId = '',
    strokeId = '',
    beganBounds: DOMRect;
  let capturedViewport: InkViewport, capturedBox: number[];
  let filter: InkFilter;
  let sampleWidth = 0;
  let sampleHeight = 0;
  let placing = false;
  let selectionStep = 3;
  let selectionDragged = false;
  let variablePressure = false;
  let touchFragments: Stroke[] = [];
  const candidates = $derived(visibleStrokes ? visibleStrokes(pageData.strokes) : pageData.strokes);
  const groups = $derived(groupStrokes(preview ?? candidates));
  const transform = $derived(`matrix(${viewport.transform.join(' ')})`);
  const selectedRoots = $derived(
    settings.tool === 'lasso' && $lassoSelection?.page === page ? $lassoSelection.roots : null,
  );
  const enabled = $derived(writingTool(settings.tool));
  onMount(() => {
    const off = session.subscribePage(page, (value) => (pageData = value));
    const finishEvent = () => finish(pointerType === 'touch' || capturedSettings?.tool === 'lasso');
    const cancelTouch = () => {
      if (pointerType === 'touch') finish(true);
    };
    svg.addEventListener('ink-cancel-touch', cancelTouch);
    const visibility = () => {
      if (document.visibilityState === 'hidden') finishEvent();
    };
    document.addEventListener('ink-finish', finishEvent);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', finishEvent);
    return () => {
      if ($lassoSelection?.page === page) lassoSelection.set(null);
      off();
      svg.removeEventListener('ink-cancel-touch', cancelTouch);
      document.removeEventListener('ink-finish', finishEvent);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', finishEvent);
    };
  });
  onDestroy(() => {
    finish(pointerType === 'touch' || capturedSettings?.tool === 'lasso');
    cancelAnimationFrame(frame);
    erase?.free();
  });
  // A zoom/rotation change finalizes the old coordinate space first.
  $effect(() => {
    const v = viewport;
    const tool = settings.tool;
    return () => {
      void v;
      void tool;
      finish(pointerType === 'touch' || capturedSettings?.tool === 'lasso');
    };
  });
  function point(e: PointerEvent): InkPoint {
    const rawPressure =
      e.pointerType === 'pen' && e.pressure > 0 && e.pressure <= 1 ? e.pressure : null;
    const brush = capturedSettings.tool === 'pen' ? capturedSettings.penBrush : 'ballpoint';
    const pressure =
      brush === 'ballpoint'
        ? null
        : rawPressure === null
          ? (points.at(-1)?.pressure ?? null)
          : brush === 'brush'
            ? rawPressure * rawPressure
            : rawPressure;
    return inkPoint(e.clientX, e.clientY, beganBounds, capturedViewport, capturedBox, pressure);
  }
  function down(e: PointerEvent) {
    if (!enabled || pointer !== null || e.button !== 0) return;
    if (
      e.pointerType === 'touch' &&
      ((!settings.fingerDrawing && !(settings.tool === 'lasso' && $placingInk)) ||
        session.penActive ||
        performance.now() - session.penFinishedAt < 450)
    )
      return;
    if (!pageData.loaded || pageData.error || session.inputBlocked) {
      onError(
        new Error(
          session.failed
            ? 'Ink is not saved. Use Retry ink before drawing again.'
            : session.inputBlocked
              ? 'Undo or redo is still finishing. Wait before drawing.'
              : 'Ink is still loading. Wait before drawing.',
        ),
      );
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    window.getSelection()?.removeAllRanges();
    pointer = e.pointerId;
    pointerType = e.pointerType;
    capturedSettings = { ...settings };
    capturedViewport = viewport;
    capturedBox = [...box];
    beganBounds = svg.getBoundingClientRect();
    startTime = Math.max(Date.now(), (pageData.strokes.at(-1)?.createdAt ?? 0) + 1);
    if (settings.tool === 'lasso') {
      lassoSelection.set(null);
      placing = $placingInk;
      selectionStep = 3;
      selectionDragged = false;
    } else {
      rootId = crypto.randomUUID();
      strokeId = rootId;
    }
    variablePressure = false;
    points = [];
    touchFragments = [];
    const [a, b, c, d] = viewport.transform;
    sampleWidth = Math.hypot(a, b) * (box[2] - box[0]);
    sampleHeight = Math.hypot(c, d) * (box[3] - box[1]);
    filter = new InkFilter(
      settings.tool === 'eraser' || settings.tool === 'lasso' ? 'off' : settings.stabilization,
      sampleWidth,
      sampleHeight,
    );
    if (e.pointerType === 'pen') session.penActive = true;
    try {
      svg.setPointerCapture(e.pointerId);
      const first = filter.sample(point(e), e.timeStamp);
      variablePressure = first.pressure !== null;
      points.push(first);
      if (e.pointerType !== 'touch') {
        startErase();
        schedule();
      }
    } catch (error) {
      pointer = null;
      session.penActive = false;
      erase?.free();
      erase = undefined;
      try {
        svg.releasePointerCapture(e.pointerId);
      } catch {
        /* no capture */
      }
      onError(error);
    }
  }
  function startErase() {
    if (capturedSettings.tool !== 'eraser' || erase) return;
    base = eraserStrokes
      ? eraserStrokes(pageData.strokes, capturedSettings.eraserMode === 'stroke')
      : candidates;
    erase = new InkEraser(JSON.stringify(base));
    eraseBatch = [...points];
    replacements = [];
    previousErase = '';
  }
  function move(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (session.failed) {
      finish(capturedSettings.tool === 'lasso');
      return;
    }
    if (capturedSettings.tool === 'lasso') {
      sampleSelection(e);
      return;
    }
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const sample of events.length ? events : [e]) {
      const p = filter.sample(point(sample), sample.timeStamp);
      const last = points.at(-1)!;
      if (Math.hypot((p.x - last.x) * (box[2] - box[0]), (p.y - last.y) * (box[3] - box[1])) < 0.08)
        continue;
      points.push(p);
      variablePressure ||= p.pressure !== null;
      if (capturedSettings.tool === 'eraser') {
        if (erase) eraseBatch.push(p);
        else {
          try {
            startErase();
          } catch (error) {
            onError(error);
            finish(true);
            return;
          }
        }
        if (points.length > 2) points.shift();
        if (eraseBatch.length >= 4096) paint();
      }
      if (points.length >= 8180) {
        finish(false, true);
      }
    }
    if (points.length > 1) schedule();
  }
  function sampleSelection(e: PointerEvent) {
    const p = point(e);
    const last = points.at(-1)!;
    if (Math.hypot((p.x - last.x) * sampleWidth, (p.y - last.y) * sampleHeight) < selectionStep)
      return;
    selectionDragged = true;
    if (placing) return;
    points.push(p);
    if (points.length === 512) {
      points = points.filter((_, index) => index % 2 === 0 || index === 511);
      selectionStep *= 2;
    }
    schedule();
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function paint() {
    frame = 0;
    if (pointer === null) return;
    const w = capturedBox[2] - capturedBox[0],
      h = capturedBox[3] - capturedBox[1],
      x = capturedBox[0],
      y = capturedBox[1];
    if (capturedSettings.tool === 'lasso') {
      if (!placing) lassoDraft.setAttribute('d', centerPath(points, w, h, x, y));
      return;
    }
    if (erase) {
      if (eraseBatch.length) {
        const batch = eraseBatch;
        eraseBatch = [];
        const result = erase.erase(
          JSON.stringify(batch),
          capturedSettings.eraserSize / 2,
          capturedSettings.eraserMode,
          capturedSettings.eraserTarget,
        );
        if (result !== previousErase) {
          previousErase = result;
          replacements = (JSON.parse(result) as { replacements: typeof replacements }).replacements;
          const changed = new Map(replacements.map((replacement) => [replacement.id, replacement]));
          preview = changed.size
            ? base
                .flatMap((stroke) => {
                  const replacement = changed.get(stroke.id);
                  return replacement
                    ? replacement.segments.map((segment, index) => ({
                        ...stroke,
                        id: stroke.id + ':preview:' + index,
                        points: segment,
                      }))
                    : [stroke];
                })
                .sort(strokeOrder)
            : null;
        }
      }
      const p = points.at(-1)!;
      cursor.setAttribute('cx', String(x + p.x * w));
      cursor.setAttribute('cy', String(y + p.y * h));
      cursor.setAttribute('r', String(capturedSettings.eraserSize / 2));
      cursor.style.display = '';
      return;
    }
    const width =
      capturedSettings.tool === 'marker' ? capturedSettings.markerWidth : capturedSettings.penWidth;
    const color =
      capturedSettings.tool === 'marker' ? capturedSettings.markerColor : capturedSettings.penColor;
    const targetDraft = capturedSettings.tool === 'marker' ? markerDraft : draft;
    const targetPath = capturedSettings.tool === 'marker' ? markerPath : path;
    const targetDot = capturedSettings.tool === 'marker' ? markerDot : dot;
    targetDraft.setAttribute('opacity', capturedSettings.tool === 'marker' ? '.28' : '1');

    const pressure = variablePressure;
    const draw = (node: SVGPathElement, samples: InkPoint[]) => {
      node.setAttribute(
        'd',
        pressure ? penOutline(samples, w, h, width, x, y) : roundedStrokePath(samples, w, h, x, y),
      );
      node.setAttribute('fill', pressure ? color : 'none');
      node.setAttribute('stroke', pressure ? 'none' : color);
      node.setAttribute('stroke-width', String(width));
    };
    // Seal older geometry as the pointer moves. A shared sample joins chunks;
    // a marker's parent group applies opacity once.
    while (points.length - renderedPoints > liveChunkSize + 1) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      draw(path, points.slice(renderedPoints, renderedPoints + liveChunkSize + 1));
      renderedPoints += liveChunkSize;
      targetDraft.insertBefore(path, targetPath);
      liveChunks.push(path);
    }
    draw(targetPath, points.slice(renderedPoints));
    const p = points[0];
    targetDot.setAttribute('cx', String(x + p.x * w));
    targetDot.setAttribute('cy', String(y + p.y * h));
    targetDot.setAttribute('r', String(width / 2));
    targetDot.setAttribute('fill', color);
    targetDot.style.display = points.length === 1 && !pressure ? '' : 'none';
  }
  function finish(cancelled: boolean, continuing = false) {
    if (pointer === null) return;
    cancelAnimationFrame(frame);
    frame = 0;
    const id = pointer;
    const tail = points.at(-1)!;
    try {
      if (capturedSettings.tool === 'lasso') {
        if (!cancelled) {
          if (placing && !selectionDragged)
            session.pasteSelection(
              page,
              tail,
              capturedBox[2] - capturedBox[0],
              capturedBox[3] - capturedBox[1],
            );
          if (!placing && points.length >= 3) {
            const roots = lassoRoots(points, candidates);
            lassoSelection.set(roots.size ? { page, polygon: points, roots } : null);
          }
        }
      } else if (!(cancelled && pointerType === 'touch')) {
        startErase();
        paint();
        if (erase) {
          const before = base.filter((s) => replacements.some((r) => r.id === s.id));
          const after = before.flatMap((s) =>
            replacements
              .find((r) => r.id === s.id)!
              .segments.map((segment) => ({
                ...s,
                id: crypto.randomUUID(),
                points: segment,
                updatedAt: Math.max(Date.now(), s.createdAt, s.updatedAt + 1),
              })),
          );
          session.commit({ documentId: session.documentId, page, before, after }, true);
        } else if (points.length) {
          const kind = capturedSettings.tool === 'marker' ? 'marker' : 'pen';
          const stroke: Stroke = {
            version: 1,
            id: strokeId,
            rootId,
            documentId: session.documentId,
            page,
            kind,
            color: kind === 'marker' ? capturedSettings.markerColor : capturedSettings.penColor,
            width:
              (kind === 'marker' ? capturedSettings.markerWidth : capturedSettings.penWidth) /
              Math.min(capturedBox[2] - capturedBox[0], capturedBox[3] - capturedBox[1]),
            opacity: kind === 'marker' ? 0.28 : 1,
            pageWidth: capturedBox[2] - capturedBox[0],
            pageHeight: capturedBox[3] - capturedBox[1],
            points,
            createdAt: startTime,
            updatedAt: Math.max(Date.now(), startTime),
          };
          if (pointerType === 'touch') touchFragments.push(stroke);
          if (pointerType !== 'touch' || !continuing) {
            session.commit(
              {
                documentId: session.documentId,
                page,
                before: [],
                after: pointerType === 'touch' ? touchFragments : [stroke],
              },
              true,
            );
          }
        }
      }
    } catch (e) {
      onError(e);
    } finally {
      pointer = null;
      erase?.free();
      erase = undefined;
      preview = null;
      points = [];
      replacements = [];
      const keepTouchDraft = continuing && pointerType === 'touch' && !session.failed;
      if (keepTouchDraft) {
        const target = capturedSettings.tool === 'marker' ? markerPath : path;
        const tail = target.cloneNode() as SVGPathElement;
        target.before(tail);
        liveChunks.push(tail);
      } else {
        for (const node of liveChunks) node.remove();
        liveChunks.length = 0;
      }
      renderedPoints = 0;
      lassoDraft?.setAttribute('d', '');
      path?.setAttribute('d', '');
      markerPath?.setAttribute('d', '');
      if (markerDot) markerDot.style.display = 'none';
      if (dot) dot.style.display = 'none';
      if (cursor) cursor.style.display = 'none';
      if (continuing && !session.failed) {
        pointer = id;
        points = [tail];
        variablePressure = tail.pressure !== null;
        strokeId = crypto.randomUUID();
        return;
      }
      touchFragments = [];
      if (pointerType === 'pen') {
        session.penActive = false;
        session.penFinishedAt = performance.now();
      }
      try {
        if (svg?.hasPointerCapture(id)) svg.releasePointerCapture(id);
      } catch {
        /* detached */
      }
    }
  }
</script>

<svg
  class="ink-marker-layer"
  viewBox={`0 0 ${viewport.width} ${viewport.height}`}
  aria-hidden="true"
>
  <g {transform}>
    {#each groups.filter((g) => g.kind === 'marker') as group (group.rootId)}<g
        opacity={group.opacity}
        data-ink-kind="marker"
        >{#each group.strokes as stroke (stroke.id)}<InkStroke
            {stroke}
            {box}
            selected={selectedRoots?.has(stroke.rootId) ?? false}
          />{/each}</g
      >{/each}
    <g bind:this={markerDraft}
      ><path bind:this={markerPath} stroke-linecap="round" stroke-linejoin="round" /><circle
        bind:this={markerDot}
        style="display:none"
      /></g
    >
  </g>
</svg>
<!-- Drawing is also available with mouse and optional finger input; tool buttons are keyboard accessible. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<svg
  class="ink-layer"
  class:ink-interactive={enabled}
  bind:this={svg}
  viewBox={`0 0 ${viewport.width} ${viewport.height}`}
  aria-label={'Freehand annotations on page ' + page}
  data-ink-loaded={pageData.loaded}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={(e) => {
    if (pointer === e.pointerId) {
      e.stopPropagation();
      if (capturedSettings.tool === 'lasso') {
        sampleSelection(e);
        if (placing && !selectionDragged) points[0] = point(e);
        finish(false);
        return;
      }
      const end = filter.sample(point(e), e.timeStamp, true),
        last = points.at(-1)!;
      if (Math.hypot(end.x - last.x, end.y - last.y) > 1e-6) {
        points.push(end);
        variablePressure ||= end.pressure !== null;
        if (erase) eraseBatch.push(end);
      }
      finish(false);
    }
  }}
  onpointercancel={(e) => {
    if (pointer === e.pointerId) finish(true);
  }}
  onlostpointercapture={(e) => {
    if (pointer === e.pointerId) finish(true);
  }}
>
  <g {transform}>
    {#each groups.filter((g) => g.kind === 'pen') as group (group.rootId)}<g
        opacity={group.opacity}
        data-ink-kind={group.kind}
        >{#each group.strokes as stroke (stroke.id)}<InkStroke
            {stroke}
            {box}
            selected={selectedRoots?.has(stroke.rootId) ?? false}
          />{/each}</g
      >{/each}
    <g bind:this={draft}
      ><path bind:this={path} stroke-linecap="round" stroke-linejoin="round" /><circle
        bind:this={dot}
        style="display:none"
      /></g
    >
    {#if settings.tool === 'lasso' && $lassoSelection?.page === page}
      <path
        class="lasso-outline lasso-complete"
        d={centerPath($lassoSelection.polygon, box[2] - box[0], box[3] - box[1], box[0], box[1]) +
          ' Z'}
        vector-effect="non-scaling-stroke"
      />
    {/if}
    <path class="lasso-outline" bind:this={lassoDraft} vector-effect="non-scaling-stroke" />
    <circle
      bind:this={cursor}
      fill="#ffffff44"
      stroke="#333"
      stroke-width="0.7"
      style="display:none"
    />
  </g>
</svg>
