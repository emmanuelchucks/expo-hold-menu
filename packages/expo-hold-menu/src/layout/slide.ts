import type { HoldMenuPoint } from "./placement";

export const DEFAULT_SLIDE_START_DISTANCE = 10;

export type SlideEnding = { readonly kind: "pick"; readonly id: string } | { readonly kind: "stayOpen" };

export interface SlideScrubber {
  readonly start: HoldMenuPoint;
  readonly startDistance: number;
  readonly isSliding: () => boolean;
  readonly over: () => string | null;
  move: (point: HoldMenuPoint, itemAt: (point: HoldMenuPoint) => string | null) => boolean;
  end: (point: HoldMenuPoint, itemAt: (point: HoldMenuPoint) => string | null) => SlideEnding;
  cancel: () => SlideEnding;
}

export function createSlideScrubber(
  start: HoldMenuPoint,
  startDistance: number = DEFAULT_SLIDE_START_DISTANCE,
): SlideScrubber {
  let sliding = false;
  let currentOver: string | null = null;

  const reset = () => {
    sliding = false;
    currentOver = null;
  };

  return {
    start,
    startDistance,
    isSliding: () => sliding,
    over: () => currentOver,
    move(point, itemAt) {
      if (!sliding) {
        if (Math.hypot(point.x - start.x, point.y - start.y) < startDistance) return false;
        sliding = true;
      }
      const now = itemAt(point);
      if (now === currentOver) return false;
      currentOver = now;
      return true;
    },
    end(point, itemAt) {
      const picked = sliding ? itemAt(point) : null;
      reset();
      return picked !== null ? { kind: "pick", id: picked } : { kind: "stayOpen" };
    },
    cancel() {
      reset();
      return { kind: "stayOpen" };
    },
  };
}
