import type { Crop } from '../core/index.ts';

const FULL: Crop = { x: 0, y: 0, width: 1, height: 1 };
/** Smallest crop, as a share of each side. */
const MIN_SIZE = 0.05;
const KEY_STEP = 0.01;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * The crop frame drawn over the source image. Drag inside it to move it, or
 * drag a corner to resize it. Arrow keys do the same for the focused part.
 */
export function createCropper(root: HTMLElement) {
  const canvas = root.querySelector('canvas')!;
  const box = root.querySelector<HTMLElement>('.crop-box')!;
  let crop: Crop = { ...FULL };
  /** Width of the whole image divided by its height. */
  let imageRatio = 1;
  /** Crop width for each unit of crop height, both as shares of the image, or null for any shape. */
  let locked: number | null = null;

  function set(next: Crop): void {
    crop = next;
    box.style.left = `${crop.x * 100}%`;
    box.style.top = `${crop.y * 100}%`;
    box.style.width = `${crop.width * 100}%`;
    box.style.height = `${crop.height * 100}%`;
  }

  function move(start: Crop, dx: number, dy: number): void {
    set({
      ...start,
      x: clamp(start.x + dx, 0, 1 - start.width),
      y: clamp(start.y + dy, 0, 1 - start.height),
    });
  }

  /** Move one corner and keep the opposite corner where it is. */
  function resize(start: Crop, corner: DOMStringMap, dx: number, dy: number): void {
    let { x: left, y: top } = start;
    let right = left + start.width;
    let bottom = top + start.height;
    if (corner.x === 'left') left = clamp(left + dx, 0, right - MIN_SIZE);
    else right = clamp(right + dx, left + MIN_SIZE, 1);
    if (corner.y === 'top') top = clamp(top + dy, 0, bottom - MIN_SIZE);
    else bottom = clamp(bottom + dy, top + MIN_SIZE, 1);
    set({ x: left, y: top, width: right - left, height: bottom - top });
  }

  /** Like resize, but keeps the shape. Follows whichever direction was dragged further. */
  function resizeLocked(start: Crop, corner: DOMStringMap, dx: number, dy: number, ratio: number): void {
    const right = start.x + start.width;
    const bottom = start.y + start.height;
    const isLeft = corner.x === 'left';
    const isTop = corner.y === 'top';
    const byWidth = (isLeft ? -dx : dx) / ratio;
    const byHeight = isTop ? -dy : dy;
    const growth = Math.abs(byWidth) > Math.abs(byHeight) ? byWidth : byHeight;
    const max = Math.min(isTop ? bottom : 1 - start.y, (isLeft ? right : 1 - start.x) / ratio);
    // Neither side goes below the smallest size, unless the crop is already smaller.
    const min = Math.min(start.height, Math.max(MIN_SIZE, MIN_SIZE / ratio));
    const height = clamp(start.height + growth, min, max);
    const width = height * ratio;
    set({
      x: isLeft ? Math.max(0, right - width) : start.x,
      y: isTop ? Math.max(0, bottom - height) : start.y,
      width,
      height,
    });
  }

  function change(target: HTMLElement, start: Crop, dx: number, dy: number): void {
    if (target === box) move(start, dx, dy);
    else if (locked) resizeLocked(start, target.dataset, dx, dy, locked);
    else resize(start, target.dataset, dx, dy);
  }

  for (const target of [box, ...box.querySelectorAll<HTMLElement>('button')]) {
    let drag: { x: number; y: number; crop: Crop } | null = null;
    target.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      target.setPointerCapture(event.pointerId);
      drag = { x: event.clientX, y: event.clientY, crop };
    });
    target.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const area = root.getBoundingClientRect();
      change(target, drag.crop, (event.clientX - drag.x) / area.width, (event.clientY - drag.y) / area.height);
    });
    target.addEventListener('lostpointercapture', () => (drag = null));
    target.addEventListener('keydown', (event) => {
      const steps: Record<string, [number, number]> = {
        ArrowLeft: [-KEY_STEP, 0],
        ArrowRight: [KEY_STEP, 0],
        ArrowUp: [0, -KEY_STEP],
        ArrowDown: [0, KEY_STEP],
      };
      const step = steps[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      change(target, crop, ...step);
    });
  }

  return {
    /** Show the whole image with the current crop marked. */
    open(source: CanvasImageSource, width: number, height: number, current: Crop | null): void {
      const scale = Math.min(1, 1600 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
      imageRatio = width / height;
      locked = null;
      root.style.setProperty('--ratio', String(imageRatio));
      set(current ?? { ...FULL });
      root.hidden = false;
      box.focus();
    },
    /** Keep the crop at a width divided by height, or pass null to allow any shape. */
    setShape(shape: number | null): void {
      locked = shape && shape / imageRatio;
      if (!locked) return;
      // The largest crop of this shape inside the current one, with the same centre.
      const height = Math.min(crop.height, crop.width / locked);
      const width = height * locked;
      set({ x: crop.x + (crop.width - width) / 2, y: crop.y + (crop.height - height) / 2, width, height });
    },
    close(): void {
      root.hidden = true;
    },
    /** The chosen crop, or null when it covers the whole image. */
    value(): Crop | null {
      const isFull = crop.width > 0.999 && crop.height > 0.999;
      return isFull ? null : crop;
    },
  };
}
