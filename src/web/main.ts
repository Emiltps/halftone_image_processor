import {
  createHalftone,
  cropToPixels,
  DEFAULTS,
  exportSize,
  INKS,
  maxExportWidth,
  toSVG,
  type Crop,
  type Halftone,
  type HalftoneOptions,
  type Ink,
  type Raster,
  type Size,
} from '../core/index.ts';
import { createSample } from '../sample.ts';
import { createCropper } from './crop.ts';
import { drawDial, drawHalftone } from './preview.ts';

/** Larger images are shrunk to this before screening, as in the CLI. */
const MAX_EDGE = 1600;

function $<T extends Element = HTMLElement>(selector: string, parent: ParentNode = document): T {
  const element = parent.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

const preview = $<HTMLCanvasElement>('#preview');
const stats = $('#stats');
const errorText = $('#error');
const fileInput = $<HTMLInputElement>('#file');

/** The opened image at full size. Crops are always taken from this. */
let source: ImageBitmap | HTMLCanvasElement = sampleCanvas();
let crop: Crop | null = null;
let image: Raster = readSource();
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

/** Read the cropped part of the source, shrunk if it is very large. */
function readSource(): Raster {
  const area = cropToPixels(source.width, source.height, crop ?? { x: 0, y: 0, width: 1, height: 1 });
  const scale = Math.min(1, MAX_EDGE / Math.max(area.width, area.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(area.width * scale));
  canvas.height = Math.max(1, Math.round(area.height * scale));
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
  if (!frame) frame = requestAnimationFrame(render);
}

// Sliders

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}`;
const sliders = {
  brightness: signed,
  contrast: signed,
  cellSize: (v: number) => `${v} px`,
  dotScale: (v: number) => `${Math.round(v * 100)}%`,
  blackAmount: (v: number) => `${Math.round(v * 100)}%`,
};
type SliderKey = keyof typeof sliders;
const sliderKeys = Object.keys(sliders) as SliderKey[];

function syncSlider(key: SliderKey): void {
  $<HTMLInputElement>(`#${key}`).value = String(options[key]);
  $(`#${key}-value`).textContent = sliders[key](options[key]);
}

for (const key of sliderKeys) {
  const input = $<HTMLInputElement>(`#${key}`);
  input.addEventListener('input', () => {
    options[key] = input.valueAsNumber;
    syncSlider(key);
    scheduleRender();
  });
}

const paperInput = $<HTMLInputElement>('#paper');
paperInput.addEventListener('input', () => {
  options.paper = paperInput.value;
  syncInks.forEach((sync) => sync());
  scheduleRender();
});

// Ink dials

function createInkControl(ink: Ink): () => void {
  const root = $('.ink', $<HTMLTemplateElement>('#ink-template').content.cloneNode(true) as DocumentFragment);
  const dial = $<HTMLCanvasElement>('.dial', root);
  const toggle = $<HTMLInputElement>('input[type=checkbox]', root);
  const color = $<HTMLInputElement>('input[type=color]', root);
  const name = ink[0]!.toUpperCase() + ink.slice(1);
  $('.toggle span', root).textContent = name;
  dial.setAttribute('aria-label', `${name} dot angle`);
  color.setAttribute('aria-label', `${name} ink colour`);

  function sync(): void {
    const settings = options.inks[ink];
    toggle.checked = settings.enabled;
    color.value = settings.color;
    root.classList.toggle('off', !settings.enabled);
    $('output', root).textContent = `${settings.angle}°`;
    dial.setAttribute('aria-valuenow', String(settings.angle));
    dial.setAttribute('aria-valuetext', `${settings.angle} degrees`);
    drawDial(dial, settings.color, settings.angle, options.paper);
  }

  function update(change: Partial<HalftoneOptions['inks'][Ink]>): void {
    Object.assign(options.inks[ink], change);
    sync();
    scheduleRender();
  }

  // A square grid looks the same every 90 degrees, so angles wrap at 90.
  const setAngle = (angle: number) => update({ angle: ((Math.round(angle) % 90) + 90) % 90 });

  const pointerAngle = (event: PointerEvent) => {
    const box = dial.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    return (Math.atan2(y, x) * 180) / Math.PI;
  };
  let grabbed: number | null = null;
  dial.addEventListener('pointerdown', (event) => {
    dial.setPointerCapture(event.pointerId);
    grabbed = options.inks[ink].angle - pointerAngle(event);
  });
  dial.addEventListener('pointermove', (event) => {
    if (grabbed !== null) setAngle(grabbed + pointerAngle(event));
  });
  dial.addEventListener('lostpointercapture', () => (grabbed = null));
  dial.addEventListener('keydown', (event) => {
    const { angle } = options.inks[ink];
    const next: Record<string, number> = {
      ArrowRight: angle + 1,
      ArrowUp: angle + 1,
      ArrowLeft: angle - 1,
      ArrowDown: angle - 1,
      PageUp: angle + 15,
      PageDown: angle - 15,
      Home: 0,
      End: 89,
    };
    const target = next[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setAngle(target);
  });

  toggle.addEventListener('change', () => update({ enabled: toggle.checked }));
  color.addEventListener('input', () => update({ color: color.value }));
  $('#inks').append(root);
  return sync;
}

const syncInks = INKS.map(createInkControl);

function syncControls(): void {
  sliderKeys.forEach(syncSlider);
  paperInput.value = options.paper;
  syncInks.forEach((sync) => sync());
}

$('#panel').addEventListener('reset', (event) => {
  event.preventDefault();
  options = structuredClone(DEFAULTS);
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
    image = readSource();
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

function showCropper(open: boolean): void {
  if (open) {
    preview.hidden = true;
    cropper.open(source, source.width, source.height, crop);
  } else {
    cropper.close();
    preview.hidden = false;
  }
  $('#crop-apply').hidden = $('#crop-cancel').hidden = !open;
  cropStart.hidden = open;
  cropStart.textContent = crop ? 'Change crop' : 'Crop image';
  cropRemove.hidden = open || !crop;
  syncExport();
}

function applyCrop(next: Crop | null): void {
  crop = next;
  image = readSource();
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
  downloadButton.textContent = `Download ${format.toUpperCase()}`;
  inksButton.textContent = `Download each ink as ${format.toUpperCase()}`;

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
