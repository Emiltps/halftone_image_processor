import type { InkOptions } from '../core/index.ts';
import { $ } from './dom.ts';
import { drawDial } from './preview.ts';

export interface InkControlOptions {
  name: string;
  /** Changed in place by the control. */
  settings: InkOptions;
  paper: () => string;
  onChange: () => void;
  /** Shows a remove button when given. */
  onRemove?: () => void;
}

export interface InkControl {
  root: HTMLElement;
  /** Redraw after the settings or paper change elsewhere. */
  sync: () => void;
}

/** One ink: a dial that shows and sets its dot angle, an on/off switch and a colour. */
export function createInkControl({ name, settings, paper, onChange, onRemove }: InkControlOptions): InkControl {
  const root = $('.ink', $<HTMLTemplateElement>('#ink-template').content.cloneNode(true) as DocumentFragment);
  const dial = $<HTMLCanvasElement>('.dial', root);
  const toggle = $<HTMLInputElement>('input[type=checkbox]', root);
  const color = $<HTMLInputElement>('input[type=color]', root);
  const remove = $<HTMLButtonElement>('.remove', root);
  $('.toggle span', root).textContent = name;
  dial.setAttribute('aria-label', `${name} dot angle`);
  color.setAttribute('aria-label', `${name} ink colour`);
  remove.setAttribute('aria-label', `Remove ${name}`);
  remove.hidden = !onRemove;

  function sync(): void {
    toggle.checked = settings.enabled;
    color.value = settings.color;
    root.classList.toggle('off', !settings.enabled);
    $('output', root).textContent = `${settings.angle}°`;
    dial.setAttribute('aria-valuenow', String(settings.angle));
    dial.setAttribute('aria-valuetext', `${settings.angle} degrees`);
    drawDial(dial, settings.color, settings.angle, paper());
  }

  function update(change: Partial<InkOptions>): void {
    Object.assign(settings, change);
    sync();
    onChange();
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
    grabbed = settings.angle - pointerAngle(event);
  });
  dial.addEventListener('pointermove', (event) => {
    if (grabbed !== null) setAngle(grabbed + pointerAngle(event));
  });
  dial.addEventListener('lostpointercapture', () => (grabbed = null));
  dial.addEventListener('keydown', (event) => {
    const { angle } = settings;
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
  if (onRemove) remove.addEventListener('click', onRemove);
  sync();
  return { root, sync };
}
