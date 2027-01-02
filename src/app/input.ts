import type { Camera } from '../render/camera.ts';

export interface InputHandlers {
  /** A click or tap that was not a drag. Coordinates in CSS pixels of the canvas. */
  tap(x: number, y: number): void;
}

const DRAG_THRESHOLD = 6;

/** Mouse, touch and pen through one set of pointer events: drag, wheel, pinch, tap. */
export function attachInput(canvas: HTMLCanvasElement, camera: Camera, handlers: InputHandlers): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let travelled = 0;
  let pinched = false;

  const local = (e: PointerEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 1) return;
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size === 0) {
      travelled = 0;
      pinched = false;
    } else {
      pinched = true;
    }
    pointers.set(e.pointerId, local(e));
  });

  canvas.addEventListener('pointermove', (e) => {
    const before = pointers.get(e.pointerId);
    if (!before) return;
    const now = local(e);
    if (pointers.size === 1) {
      travelled += Math.abs(now.x - before.x) + Math.abs(now.y - before.y);
      if (travelled > DRAG_THRESHOLD || pinched) camera.pan(now.x - before.x, now.y - before.y);
    } else if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== e.pointerId)![1];
      const wasX = (before.x + other.x) / 2;
      const wasY = (before.y + other.y) / 2;
      const midX = (now.x + other.x) / 2;
      const midY = (now.y + other.y) / 2;
      const wasGap = Math.hypot(before.x - other.x, before.y - other.y);
      const gap = Math.hypot(now.x - other.x, now.y - other.y);
      camera.pan(midX - wasX, midY - wasY);
      if (wasGap > 1) camera.zoomAt(midX, midY, gap / wasGap);
    }
    pointers.set(e.pointerId, now);
  });

  const release = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && pointers.size === 0 && !pinched && travelled <= DRAG_THRESHOLD) {
      const p = local(e);
      handlers.tap(p.x, p.y);
    }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  // Browsers follow a touch up with a click, which would land on a button of the panel the tap has just opened.
  canvas.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = local(e);
      const pixels = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      camera.zoomAt(p.x, p.y, Math.exp(-pixels * 0.0016));
    },
    { passive: false },
  );
}
