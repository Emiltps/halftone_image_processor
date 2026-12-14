import {
  createHalftone,
  createTween,
  cropToPixels,
  DEFAULTS,
  exportSize,
  findPalette,
  frameAt,
  INKS,
  maxExportWidth,
  mixCrop,
  PALETTE_ANGLES,
  PALETTE_SIZE,
  RISO_COLORS,
  timelineLength,
  toSVG,
  type Crop,
  type Halftone,
  type HalftoneOptions,
  type InkOptions,
  type Keyframe,
  type Raster,
  type Size,
} from '../core/index.ts';
import { createSample } from '../sample.ts';
import { createCropper } from './crop.ts';
import { $, setText } from './dom.ts';
import { createInkControl, type InkControl } from './inks.ts';
import { drawFitted, drawHalftone } from './preview.ts';
import { createTimeline } from './timeline.ts';
import { createVideo, isVertical, VERTICAL, videoSize } from './video.ts';

/** Larger images are shrunk to this before screening, as in the CLI. */
const MAX_EDGE = 1600;

const preview = $<HTMLCanvasElement>('#preview');
const stats = $('#stats');
const errorText = $('#error');
const fileInput = $<HTMLInputElement>('#file');

/** The opened image at full size. Crops are always taken from this. */
let source: ImageBitmap | HTMLCanvasElement = sampleCanvas();
let crop: Crop | null = null;
/** The picture behind the preview. */
let image: Raster = readSource(crop);
let imageName = 'sample';
let options: HalftoneOptions = structuredClone(DEFAULTS);
let halftone: Halftone;

function sampleCanvas(): HTMLCanvasElement {
  const { width, height, data } = createSample();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return canvas;
}

/** Size of a cropped part of the source, shrunk if it is very large. */
function shrink({ width, height }: Size): Size {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function pixelArea(part: Crop | null) {
  return cropToPixels(source.width, source.height, part ?? { x: 0, y: 0, width: 1, height: 1 });
}

/**
 * Read the cropped part of the source. A moving crop can start between pixels,
 * because slow movement would otherwise jump from one pixel to the next.
 */
function readSource(part: Crop | null, moving = false): Raster {
  const area =
    part && moving
      ? {
          left: part.x * source.width,
          top: part.y * source.height,
          width: part.width * source.width,
          height: part.height * source.height,
        }
      : pixelArea(part);
  const canvas = document.createElement('canvas');
  Object.assign(canvas, shrink(area));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, area.left, area.top, area.width, area.height, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

// Rendering

let frame = 0;
let sizeTimer = 0;

function render(): void {
  frame = 0;
  halftone = createHalftone(image, options);
  drawHalftone(preview, halftone);

  const dots = halftone.layers.reduce((sum, layer) => sum + layer.dots.length, 0);
  const summary = `${image.width} × ${image.height} px, ${dots.toLocaleString('en')} dots`;
  stats.textContent = summary;
  // Writing the SVG is slow, so measure it only once the controls settle.
  clearTimeout(sizeTimer);
  sizeTimer = window.setTimeout(() => {
    const megabytes = new Blob([toSVG(halftone)]).size / 1e6;
    stats.textContent = `${summary}, ${megabytes.toFixed(1)} MB SVG`;
  }, 300);
}

function scheduleRender(): void {
  leaveAnimation();
  if (!frame) frame = requestAnimationFrame(render);
}

// Animation

/** Whether the preview shows a moment of the animation instead of the current settings. */
let animating = false;

/** Returns a function that makes the halftone at a time, and reads the image again only when the crop moves. */
function createAnimator(): (frames: Keyframe[], time: number) => { image: Raster; halftone: Halftone } {
  let last: { key: string; source: typeof source; image: Raster } | null = null;
  return (frames, time) => {
    const { from, to, progress } = frameAt(frames, time);
    const part = mixCrop(from.crop, to.crop, progress);
    const moving = progress > 0 && JSON.stringify(from.crop) !== JSON.stringify(to.crop);
    const key = JSON.stringify([part, moving]);
    if (last?.key !== key || last.source !== source) last = { key, source, image: readSource(part, moving) };
    return { image: last.image, halftone: createTween(last.image, from.options, to.options, progress) };
  };
}

const animate = createAnimator();
/** The first frame sets the shape of the whole animation. */
const animationSize = (frames: Keyframe[]) => videoSize(shrink(pixelArea(frames[0]!.crop)));

function showAnimation(frames: Keyframe[], time: number): void {
  cancelAnimationFrame(frame);
  frame = 0;
  clearTimeout(sizeTimer);
  animating = true;
  const { width, height } = image;
  ({ image, halftone } = animate(frames, time));
  drawFitted(preview, halftone, animationSize(frames));
  stats.textContent = 'Showing the animation. Change a setting or choose a frame to go back to editing.';
  if (image.width !== width || image.height !== height) syncExport();
}

/** Go back to the current settings after showing the animation. */
function leaveAnimation(): void {
  if (!animating) return;
  animating = false;
  timeline.pause();
  image = readSource(crop);
  syncExport();
  scheduleRender();
}

function loadFrame(saved: Keyframe): void {
  animating = false;
  options = structuredClone(saved.options);
  if (options.palette) palette = options.palette;
  crop = saved.crop;
  image = readSource(crop);
  syncControls();
  showCropper(false);
  scheduleRender();
}

async function downloadVideo(
  frames: Keyframe[],
  loop: boolean,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<string> {
  const name = imageName;
  const size = animationSize(frames);
  const animateVideo = createAnimator();
  const { file, playsAnywhere } = await createVideo({
    size,
    length: timelineLength(frames),
    loop,
    draw: (canvas, time) => drawFitted(canvas, animateVideo(frames, time).halftone, size),
    onProgress,
    signal,
  });
  save(file, `${name}-halftone.mp4`);
  return playsAnywhere ? '' : 'Saved. Your browser cannot make H.264 video, so some players may not open this file.';
}

const timeline = createTimeline($('#timeline'), {
  capture: () => ({ options: structuredClone(options), crop: crop && { ...crop } }),
  load: loadFrame,
  show: showAnimation,
  leave: leaveAnimation,
  drawThumbnail(canvas, saved) {
    const result = createHalftone(readSource(saved.crop), saved.options);
    const scale = 176 / Math.max(result.width, result.height);
    const size = {
      width: Math.max(1, Math.round(result.width * scale)),
      height: Math.max(1, Math.round(result.height * scale)),
    };
    drawHalftone(canvas, result, { size });
  },
  download: downloadVideo,
});

// Sliders

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}`;
const sliders = {
  brightness: signed,
  contrast: signed,
  cellSize: (v: number) => `${v} px`,
  dotScale: (v: number) => `${Math.round(v * 100)}%`,
  blackAmount: (v: number) => `${Math.round(v * 100)}%`,
  misalignment: (v: number) => (v ? `${v} px` : 'Off'),
};
type SliderKey = keyof typeof sliders;
const sliderKeys = Object.keys(sliders) as SliderKey[];

const shuffleButton = $<HTMLButtonElement>('#shuffle');

function syncSlider(key: SliderKey): void {
  $<HTMLInputElement>(`#${key}`).value = String(options[key]);
  $(`#${key}-value`).textContent = sliders[key](options[key]);
  shuffleButton.disabled = options.misalignment === 0;
}

for (const key of sliderKeys) {
  const input = $<HTMLInputElement>(`#${key}`);
  input.addEventListener('input', () => {
    options[key] = input.valueAsNumber;
    syncSlider(key);
    scheduleRender();
  });
}

shuffleButton.addEventListener('click', () => {
  options.shuffle++;
  scheduleRender();
});

const paperInput = $<HTMLInputElement>('#paper');
paperInput.addEventListener('input', () => {
  options.paper = paperInput.value;
  inkControls.forEach((control) => control.sync());
  scheduleRender();
});

// Inks

const defaultPalette = (): InkOptions[] => toPalette(RISO_COLORS.slice(0, 3));
/** The custom inks, kept while CMYK is in use so they can be returned to. */
let palette = defaultPalette();
let inkControls: InkControl[] = [];
const addInk = $<HTMLButtonElement>('#add-ink');

function toPalette(colors: readonly string[]): InkOptions[] {
  return colors.map((color, i) => ({ color, enabled: true, angle: PALETTE_ANGLES[i]! }));
}

/** Rebuild the dials for the inks in use. */
function showInks(): void {
  const isCustom = options.palette !== null;
  const common = { paper: () => options.paper, onChange: scheduleRender };
  inkControls = isCustom
    ? palette.map((settings, i) =>
        createInkControl({
          ...common,
          settings,
          name: `Ink ${i + 1}`,
          ...(palette.length > PALETTE_SIZE.min && { onRemove: () => removeInk(i) }),
        }),
      )
    : INKS.map((ink) =>
        createInkControl({ ...common, settings: options.inks[ink], name: ink[0]!.toUpperCase() + ink.slice(1) }),
      );
  $('#inks').replaceChildren(...inkControls.map((control) => control.root));
  $<HTMLInputElement>(`input[name=ink-set][value=${isCustom ? 'custom' : 'cmyk'}]`).checked = true;
  $('#palette-actions').hidden = !isCustom;
  $('#blackAmount-row').hidden = isCustom;
  addInk.disabled = palette.length >= PALETTE_SIZE.max;
}

function usePalette(next: InkOptions[]): void {
  palette = next;
  options.palette = palette;
  showInks();
  scheduleRender();
}

function removeInk(index: number): void {
  usePalette(palette.filter((_, i) => i !== index));
  addInk.focus();
}

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name=ink-set]')) {
  radio.addEventListener('change', () => {
    options.palette = radio.value === 'custom' ? palette : null;
    showInks();
    scheduleRender();
  });
}
addInk.addEventListener('click', () => {
  const color = RISO_COLORS.find((c) => palette.every((ink) => ink.color !== c)) ?? '#000000';
  const angle = PALETTE_ANGLES.find((a) => palette.every((ink) => ink.angle !== a)) ?? 0;
  usePalette([...palette, { color, angle, enabled: true }]);
});
$('#find-inks').addEventListener('click', () => {
  leaveAnimation();
  usePalette(toPalette(findPalette(image, palette.length)));
});

function syncControls(): void {
  sliderKeys.forEach(syncSlider);
  paperInput.value = options.paper;
  showInks();
}

$('#panel').addEventListener('reset', (event) => {
  event.preventDefault();
  options = structuredClone(DEFAULTS);
  palette = defaultPalette();
  syncControls();
  resetExport();
  scheduleRender();
});
$('#panel').addEventListener('submit', (event) => event.preventDefault());

// Opening images

let latestLoad = 0;

async function openFile(file: File): Promise<void> {
  const load = ++latestLoad;
  errorText.textContent = '';
  try {
    const bitmap = await createImageBitmap(file);
    if (load !== latestLoad) return;
    if (source instanceof ImageBitmap) source.close();
    source = bitmap;
    crop = null;
    animating = false;
    image = readSource(crop);
    timeline.changeImage();
    showCropper(false);
    imageName = file.name.replace(/\.[^.]+$/, '') || 'image';
    scheduleRender();
  } catch {
    if (load !== latestLoad) return;
    errorText.textContent = `Your browser cannot open "${file.name}". Try a JPEG, PNG or WebP image.`;
  }
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void openFile(file);
  // Lets the same file be chosen again.
  fileInput.value = '';
});

document.addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('dropping');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dropping');
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dropping');
  const file = event.dataTransfer?.files[0];
  if (file) void openFile(file);
});

// Cropping

const cropper = createCropper($('#cropper'));
const cropStart = $<HTMLButtonElement>('#crop-start');
const cropRemove = $<HTMLButtonElement>('#crop-remove');
const cropShapes = document.querySelectorAll<HTMLInputElement>('input[name=crop-shape]');

/** Keep the crop at 9:16, or let it take any shape. */
function setCropShape(vertical: boolean): void {
  for (const radio of cropShapes) radio.checked = (radio.value === 'vertical') === vertical;
  cropper.setShape(vertical ? VERTICAL.width / VERTICAL.height : null);
}
for (const radio of cropShapes) {
  radio.addEventListener('change', () => setCropShape(radio.value === 'vertical'));
}

function showCropper(open: boolean): void {
  // The strip would leave little room for the image.
  $('#timeline').hidden = open;
  if (open) {
    leaveAnimation();
    preview.hidden = true;
    cropper.open(source, source.width, source.height, crop);
    setCropShape(crop !== null && isVertical(pixelArea(crop)));
  } else {
    cropper.close();
    preview.hidden = false;
  }
  $('#crop-apply').hidden = $('#crop-cancel').hidden = $('#crop-shape').hidden = !open;
  cropStart.hidden = open;
  cropStart.textContent = crop ? 'Change crop' : 'Crop image';
  cropRemove.hidden = open || !crop;
  syncExport();
}

function applyCrop(next: Crop | null): void {
  crop = next;
  image = readSource(crop);
  scheduleRender();
  showCropper(false);
  cropStart.focus();
}

function cancelCrop(): void {
  showCropper(false);
  cropStart.focus();
}

cropStart.addEventListener('click', () => showCropper(true));
cropRemove.addEventListener('click', () => applyCrop(null));
$('#crop-apply').addEventListener('click', () => applyCrop(cropper.value()));
$('#crop-cancel').addEventListener('click', cancelCrop);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#cropper').hidden) cancelCrop();
});

// Downloads

type Format = 'svg' | 'png' | 'jpg';

const FORMAT_HINTS: Record<Format, string> = {
  svg: 'Scales to any size, and opens in design apps.',
  png: 'Sharp at the size you choose.',
  jpg: 'Smaller files, easy to share.',
};
const widthInput = $<HTMLInputElement>('#export-width');
const heightInput = $<HTMLInputElement>('#export-height');
const transparent = $<HTMLInputElement>('#transparent');
const exportError = $('#export-error');
const downloadButton = $<HTMLButtonElement>('#download');
const inksButton = $<HTMLButtonElement>('#download-inks');

let format: Format = 'svg';
/** Width the user typed, or null to follow the image. */
let chosenWidth: number | null = null;

function currentSize(): Size {
  return exportSize(image, chosenWidth ?? undefined);
}

/** Refresh the export controls, leaving the box being typed in alone. */
function syncExport(typing?: HTMLInputElement): void {
  $('#format-hint').textContent = FORMAT_HINTS[format];
  $('#size').hidden = format === 'svg';
  $('#transparent-row').hidden = format === 'jpg';
  setText(downloadButton, `Download ${format.toUpperCase()}`);
  setText(inksButton, `Download each ink as ${format.toUpperCase()}`);

  let valid = true;
  try {
    const size = currentSize();
    if (typing !== widthInput) widthInput.value = String(size.width);
    if (typing !== heightInput) heightInput.value = String(size.height);
    exportError.textContent = '';
  } catch {
    valid = format === 'svg';
    const max = maxExportWidth(image);
    const maxHeight = exportSize(image, max).height;
    exportError.textContent = valid ? '' : `Choose a size from 1 to ${max} × ${maxHeight} pixels for this image.`;
  }
  widthInput.setAttribute('aria-invalid', String(!valid));
  heightInput.setAttribute('aria-invalid', String(!valid));
  // The preview is out of sight while cropping, so wait until it is back.
  downloadButton.disabled = inksButton.disabled = !valid || exporting || !$('#cropper').hidden;
}

let exporting = false;

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name=format]')) {
  radio.addEventListener('change', () => {
    format = radio.value as Format;
    syncExport();
  });
}
widthInput.addEventListener('input', () => {
  chosenWidth = widthInput.valueAsNumber;
  syncExport(widthInput);
});
heightInput.addEventListener('input', () => {
  chosenWidth = Math.round((heightInput.valueAsNumber * image.width) / image.height);
  syncExport(heightInput);
});
// Show the exact size once typing is finished.
for (const input of [widthInput, heightInput]) input.addEventListener('change', () => syncExport());

function resetExport(): void {
  chosenWidth = null;
  transparent.checked = false;
  syncExport();
}

function save(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function createFile(result: Halftone, type: Format, size: Size, paper: boolean, ink?: string): Promise<Blob> {
  if (type === 'svg') {
    return new Blob([toSVG(result, { paper, ...(ink && { inks: [ink] }) })], { type: 'image/svg+xml' });
  }
  const canvas = document.createElement('canvas');
  drawHalftone(canvas, result, { size, paper, ink });
  const file = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, type === 'png' ? 'image/png' : 'image/jpeg', 0.92),
  );
  canvas.width = canvas.height = 0;
  if (!file) throw new Error('The browser returned no image');
  return file;
}

async function exportFiles(separate: boolean): Promise<void> {
  timeline.pause();
  // Apply a pending change first, so the file always matches the controls.
  if (frame) {
    cancelAnimationFrame(frame);
    render();
  }
  // Keep these now, in case the controls change while the files are made.
  const result = halftone;
  const type = format;
  const name = imageName;
  const size = type === 'svg' ? result : currentSize();
  // JPG cannot be transparent, so it always has paper.
  const paper = type === 'jpg' || (!separate && !transparent.checked);

  exporting = true;
  syncExport();
  const button = separate ? inksButton : downloadButton;
  button.textContent = 'Preparing…';
  // Let the button update before the drawing blocks the page.
  await new Promise((done) => setTimeout(done, 30));
  let failed = false;
  try {
    if (separate) {
      for (const { ink } of result.layers) {
        save(await createFile(result, type, size, paper, ink), `${name}-${ink}.${type}`);
      }
    } else {
      save(await createFile(result, type, size, paper), `${name}-halftone.${type}`);
    }
  } catch {
    failed = true;
  }
  exporting = false;
  syncExport();
  if (failed) exportError.textContent = 'Your browser could not make a picture this large. Try a smaller size.';
}

downloadButton.addEventListener('click', () => void exportFiles(false));
inksButton.addEventListener('click', () => void exportFiles(true));

syncControls();
syncExport();
render();
