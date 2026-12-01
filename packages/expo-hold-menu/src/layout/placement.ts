export interface HoldMenuPoint {
  readonly x: number;
  readonly y: number;
}

export interface HoldMenuSize {
  readonly width: number;
  readonly height: number;
}

export interface HoldMenuRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface HoldMenuInsets {
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
}

export interface HoldMenuLayoutOptions {
  readonly gap?: number;
  readonly margin?: number;
  readonly minScale?: number;
  readonly leastShown?: number;
  readonly boundedCaptureMultiplier?: number;
  /** Pixel density scale for output snapping (0 disables snapping). */
  readonly pixelScale?: number;
}

export type HoldMenuArrangement = "keep" | "shift" | "beside" | "shrink" | "cut";

export interface HoldMenuPlacement {
  readonly arrangement: HoldMenuArrangement;
  readonly copy: HoldMenuRect;
  readonly scale: number;
  readonly bar: HoldMenuRect | null;
  readonly actions: HoldMenuRect | null;
  readonly viewport: HoldMenuRect;
  readonly clip: HoldMenuRect;
  readonly boundedCapture: boolean;
}

export interface HoldMenuPlacementInput {
  readonly window: HoldMenuSize;
  readonly safe: HoldMenuInsets;
  readonly copy: HoldMenuRect;
  readonly bar: HoldMenuSize | null;
  readonly actions: HoldMenuSize | null;
  readonly alignRight: boolean;
  readonly options?: HoldMenuLayoutOptions;
}

export const DEFAULT_LAYOUT_OPTIONS = {
  gap: 8,
  margin: 8,
  minScale: 0.55,
  leastShown: 44,
  boundedCaptureMultiplier: 2,
  pixelScale: 0,
} as const;

/** Deterministic half-away-from-zero pixel snapping shared identically across Swift, Kotlin, and TypeScript. */
export function snap(value: number, scale: number): number {
  if (scale <= 0 || !Number.isFinite(value)) return value;
  const scaled = value * scale;
  const rounded = scaled >= 0 ? Math.floor(scaled + 0.5) : Math.ceil(scaled - 0.5);
  return rounded === 0 ? 0 : rounded / scale;
}

export function snapRect(rect: HoldMenuRect, scale: number): HoldMenuRect {
  if (scale <= 0) return rect;
  const x = snap(rect.x, scale);
  const y = snap(rect.y, scale);
  const maxX = snap(rect.x + rect.width, scale);
  const maxY = snap(rect.y + rect.height, scale);
  return {
    x,
    y,
    width: Math.max(0, maxX - x),
    height: Math.max(0, maxY - y),
  };
}

export function rectContains(rect: HoldMenuRect, point: HoldMenuPoint): boolean {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  );
}

export function computeArea(
  window: HoldMenuSize,
  safe: HoldMenuInsets,
  margin: number = DEFAULT_LAYOUT_OPTIONS.margin,
): HoldMenuRect {
  return {
    x: safe.left + margin,
    y: safe.top + margin,
    width: Math.max(0, window.width - safe.left - safe.right - 2 * margin),
    height: Math.max(0, window.height - safe.top - safe.bottom - 2 * margin),
  };
}

export function computeHoldMenuPlacement(input: HoldMenuPlacementInput): HoldMenuPlacement {
  const { window, safe, copy, bar, actions, alignRight } = input;
  const gap = input.options?.gap ?? DEFAULT_LAYOUT_OPTIONS.gap;
  const margin = input.options?.margin ?? DEFAULT_LAYOUT_OPTIONS.margin;
  const minScale = input.options?.minScale ?? DEFAULT_LAYOUT_OPTIONS.minScale;
  const leastShown = input.options?.leastShown ?? DEFAULT_LAYOUT_OPTIONS.leastShown;
  const boundedCaptureMultiplier =
    input.options?.boundedCaptureMultiplier ?? DEFAULT_LAYOUT_OPTIONS.boundedCaptureMultiplier;
  const pixelScale = input.options?.pixelScale ?? DEFAULT_LAYOUT_OPTIONS.pixelScale;

  const area = computeArea(window, safe, margin);
  const areaMaxX = area.x + area.width;
  const areaMaxY = area.y + area.height;
  const clip: HoldMenuRect = {
    x: 0,
    y: area.y,
    width: Math.max(0, window.width),
    height: Math.max(0, window.height - area.y),
  };

  const activeBar = bar !== null && bar.width > 0 && bar.height > 0 ? bar : null;
  const activeActions = actions !== null && actions.width > 0 && actions.height > 0 ? actions : null;

  const barWidth = activeBar !== null ? Math.min(activeBar.width, area.width) : 0;
  const barHeight = activeBar?.height ?? 0;
  const actionsWidth = activeActions !== null ? Math.min(activeActions.width, area.width) : 0;
  const actionsHeight = activeActions?.height ?? 0;

  const above = activeBar !== null ? barHeight + gap : 0;
  const below = activeActions !== null ? gap + actionsHeight : 0;
  const boundedCapture = window.height > 0 && copy.height > window.height * boundedCaptureMultiplier;

  const widthCapScale =
    copy.width > 0 && area.width > 0 && copy.width > area.width ? area.width / copy.width : 1;

  const copyMaxX = copy.x + copy.width;
  const copyMaxY = copy.y + copy.height;

  const clampX = (x: number, width: number): number =>
    width >= area.width ? area.x : Math.min(Math.max(x, area.x), areaMaxX - width);

  const edgeX = (width: number, copyX: number, copyWidth: number): number => {
    const wanted = alignRight ? copyX + copyWidth - width : copyX;
    return clampX(wanted, width);
  };

  const shrunk = (scale: number, y: number): HoldMenuRect => {
    const width = copy.width * scale;
    const height = copy.height * scale;
    const rawX = alignRight ? copyMaxX - width : copy.x;
    return { x: clampX(rawX, width), y, width, height };
  };

  const finalize = (placement: HoldMenuPlacement): HoldMenuPlacement => {
    if (pixelScale <= 0) return placement;
    return {
      ...placement,
      copy: snapRect(placement.copy, pixelScale),
      bar: placement.bar !== null ? snapRect(placement.bar, pixelScale) : null,
      actions: placement.actions !== null ? snapRect(placement.actions, pixelScale) : null,
      viewport: snapRect(placement.viewport, pixelScale),
      clip: snapRect(placement.clip, pixelScale),
    };
  };

  const stacked = (
    arrangement: HoldMenuArrangement,
    scale: number,
    shown?: number,
    placedActionsHeight: number = actionsHeight,
  ): HoldMenuPlacement => {
    const drawn = shrunk(scale, 0);
    const height = shown ?? drawn.height;
    const actH = activeActions !== null ? placedActionsHeight : 0;
    const belowSpace = activeActions !== null ? gap + actH : 0;
    const lowest = areaMaxY - belowSpace - height;
    const placedY = Math.max(Math.min(copy.y, lowest), area.y + above);
    const placedCopy: HoldMenuRect = { x: drawn.x, y: placedY, width: drawn.width, height };

    const placedBar: HoldMenuRect | null =
      activeBar !== null
        ? {
            x: edgeX(barWidth, placedCopy.x, placedCopy.width),
            y: placedCopy.y - above,
            width: barWidth,
            height: barHeight,
          }
        : null;
    const placedActions: HoldMenuRect | null =
      activeActions !== null
        ? {
            x: edgeX(actionsWidth, placedCopy.x, placedCopy.width),
            y: placedCopy.y + placedCopy.height + gap,
            width: actionsWidth,
            height: actH,
          }
        : null;

    return finalize({
      arrangement,
      copy: placedCopy,
      scale,
      bar: placedBar,
      actions: placedActions,
      viewport: area,
      clip,
      boundedCapture,
    });
  };

  if (
    widthCapScale >= 1 &&
    copy.x >= area.x &&
    copyMaxX <= areaMaxX &&
    copy.y - above >= area.y &&
    copyMaxY + below <= areaMaxY
  ) {
    return stacked("keep", 1);
  }

  if (widthCapScale >= 1 && above + copy.height + below <= area.height) {
    return stacked("shift", 1);
  }

  if (
    activeActions !== null &&
    window.width > window.height &&
    above + actionsHeight <= area.height &&
    copy.width > 0 &&
    copy.height > 0
  ) {
    const availableW = area.width - gap - actionsWidth;
    const availableH = area.height - above;
    if (availableW > 0 && availableH > 0) {
      const scale = Math.min(1, availableH / copy.height, availableW / copy.width);
      if (scale >= minScale) {
        const width = copy.width * scale;
        const height = copy.height * scale;
        const besideWidth = width + gap + actionsWidth;
        const besideHeight = Math.max(height, actionsHeight);
        const pairX = alignRight ? copyMaxX - besideWidth : copy.x;
        const left = clampX(pairX, besideWidth);
        const copyX = alignRight ? left + actionsWidth + gap : left;
        const copyY = Math.max(Math.min(copy.y, areaMaxY - besideHeight), area.y + above);
        const placedCopy: HoldMenuRect = { x: copyX, y: copyY, width, height };
        const placedBar: HoldMenuRect | null =
          activeBar !== null
            ? {
                x: edgeX(barWidth, copyX, width),
                y: copyY - above,
                width: barWidth,
                height: barHeight,
              }
            : null;
        const placedActions: HoldMenuRect = {
          x: alignRight ? left : copyX + width + gap,
          y: copyY,
          width: actionsWidth,
          height: actionsHeight,
        };
        return finalize({
          arrangement: "beside",
          copy: placedCopy,
          scale,
          bar: placedBar,
          actions: placedActions,
          viewport: area,
          clip,
          boundedCapture,
        });
      }
    }
  }

  const room = area.height - above - below;
  if (copy.height > 0) {
    const candidateScale = Math.min(widthCapScale, room / copy.height);
    if (candidateScale >= minScale && candidateScale <= 1) {
      return stacked("shrink", candidateScale);
    }
  } else {
    return stacked("shift", Math.min(1, widthCapScale));
  }

  const effectiveScale = Math.min(widthCapScale, minScale);
  const drawnHeight = copy.height * effectiveScale;
  const actionsGap = activeActions !== null ? gap : 0;
  const maxForCopyAndActions = Math.max(0, area.height - above - actionsGap);
  const minCopyShown = Math.min(drawnHeight, Math.min(leastShown, maxForCopyAndActions));
  const shown = Math.max(0, Math.min(drawnHeight, Math.max(room, minCopyShown)));
  const remainingForActions = Math.max(0, area.height - above - shown - actionsGap);
  const cutActionsHeight = activeActions !== null ? Math.min(actionsHeight, remainingForActions) : 0;

  return stacked("cut", effectiveScale, shown, cutActionsHeight);
}
