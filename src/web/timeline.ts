import { closeLoop, FRAME_SECONDS, timelineLength, type Keyframe } from '../core/index.ts';
import { $, setText } from './dom.ts';

export interface TimelineHooks {
  /** The current settings and crop. */
  capture: () => Omit<Keyframe, 'seconds'>;
  /** Put a frame's settings back in the controls. */
  load: (frame: Keyframe) => void;
  /** Show a moment of the animation in the preview. */
  show: (frames: Keyframe[], time: number) => void;
  /** Show the current settings again. */
  leave: () => void;
  drawThumbnail: (canvas: HTMLCanvasElement, frame: Keyframe) => void;
  /** Make and save the video. Returns a note for the user, if there is one. */
  download: (
    frames: Keyframe[],
    loop: boolean,
    onProgress: (done: number) => void,
    signal: AbortSignal,
  ) => Promise<string>;
}

interface Card {
  frame: Keyframe;
  thumbnail: HTMLCanvasElement;
}

export interface Timeline {
  pause: () => void;
  /** Adapt to a new image: forget crops, which belong to the old one, and redraw. */
  changeImage: () => void;
}

const formatTime = (seconds: number) => `${seconds.toFixed(1)} s`;

/** The strip of saved frames, with playback and video download. */
export function createTimeline(root: HTMLElement, hooks: TimelineHooks): Timeline {
  const list = $<HTMLOListElement>('#frames', root);
  const addButton = $<HTMLButtonElement>('#frame-add', root);
  const updateButton = $<HTMLButtonElement>('#frame-update', root);
  const earlierButton = $<HTMLButtonElement>('#frame-earlier', root);
  const laterButton = $<HTMLButtonElement>('#frame-later', root);
  const removeButton = $<HTMLButtonElement>('#frame-remove', root);
  const playButton = $<HTMLButtonElement>('#play', root);
  const scrubber = $<HTMLInputElement>('#scrubber', root);
  const loop = $<HTMLInputElement>('#loop', root);
  const clock = $('#clock', root);
  const downloadButton = $<HTMLButtonElement>('#download-video', root);
  const status = $('#video-status', root);
  const errorText = $('#video-error', root);

  let cards: Card[] = [];
  let selected: number | null = null;
  let time = 0;
  /** The pending animation step, or 0 when paused. */
  let playing = 0;
  let download: AbortController | null = null;

  /** The frames in playing order, which ends with the first one again when looping. */
  const frames = () => {
    const saved = cards.map((card) => card.frame);
    return loop.checked && saved.length > 1 ? closeLoop(saved) : saved;
  };

  // Frames

  /** Refresh everything except the cards themselves. */
  function sync(): void {
    const length = timelineLength(frames());
    time = Math.min(time, length);
    $('#timeline-hint', root).hidden = cards.length > 1;
    $('#frame-actions', root).hidden = cards.length === 0;
    $('#playback', root).hidden = cards.length < 2;
    list.hidden = cards.length === 0;
    updateButton.disabled = removeButton.disabled = selected === null;
    earlierButton.disabled = selected === null || selected === 0;
    laterButton.disabled = selected === null || selected === cards.length - 1;
    list.querySelectorAll('.frame').forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === selected));
    });
    scrubber.max = String(length);
    scrubber.value = String(time);
    scrubber.setAttribute('aria-valuetext', `${formatTime(time)} of ${formatTime(length)}`);
    clock.textContent = `${formatTime(time)} / ${formatTime(length)}`;
    setText(playButton, playing ? 'Pause' : 'Play');
    setText(downloadButton, download ? 'Cancel video' : 'Download MP4');
  }

  function secondsBox(frame: Keyframe, index: number): HTMLLabelElement {
    const label = document.createElement('label');
    label.className = 'gap';
    const input = document.createElement('input');
    input.type = 'number';
    input.min = String(FRAME_SECONDS.min);
    input.max = String(FRAME_SECONDS.max);
    input.step = 'any';
    input.inputMode = 'decimal';
    input.value = String(frame.seconds);
    const next = index + 1 < cards.length ? `to frame ${index + 2}` : 'back to frame 1';
    input.setAttribute('aria-label', `Seconds from frame ${index + 1} ${next}`);
    const isValid = () => input.valueAsNumber >= FRAME_SECONDS.min && input.valueAsNumber <= FRAME_SECONDS.max;
    input.addEventListener('input', () => {
      input.setAttribute('aria-invalid', String(!isValid()));
      if (!isValid()) return;
      stop();
      frame.seconds = input.valueAsNumber;
      sync();
    });
    // Once typing is finished, move a value outside the range to the nearest one allowed.
    input.addEventListener('change', () => {
      if (Number.isFinite(input.valueAsNumber)) {
        frame.seconds = Math.min(FRAME_SECONDS.max, Math.max(FRAME_SECONDS.min, input.valueAsNumber));
      }
      input.value = String(frame.seconds);
      input.setAttribute('aria-invalid', 'false');
      stop();
      sync();
    });
    label.append(input, index + 1 < cards.length ? 'sec' : 'sec to frame 1');
    return label;
  }

  function showCards(): void {
    list.replaceChildren(
      ...cards.map(({ frame, thumbnail }, i) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'frame';
        button.setAttribute('aria-label', `Frame ${i + 1}`);
        button.append(thumbnail, String(i + 1));
        button.addEventListener('click', () => {
          stop();
          selected = i;
          hooks.load(frame);
          sync();
        });
        item.append(button);
        if (i < cards.length - 1 || (loop.checked && i > 0)) item.append(secondsBox(frame, i));
        return item;
      }),
    );
    sync();
  }

  function createCard(frame: Keyframe): Card {
    const thumbnail = document.createElement('canvas');
    hooks.drawThumbnail(thumbnail, frame);
    return { frame, thumbnail };
  }

  const focusCard = (index: number) => list.querySelectorAll<HTMLElement>('.frame')[index]?.focus();

  addButton.addEventListener('click', () => {
    stop();
    cards.push(createCard({ ...hooks.capture(), seconds: FRAME_SECONDS.default }));
    selected = cards.length - 1;
    showCards();
    list.scrollLeft = list.scrollWidth;
  });

  updateButton.addEventListener('click', () => {
    if (selected === null) return;
    stop();
    cards[selected] = createCard({ ...hooks.capture(), seconds: cards[selected]!.frame.seconds });
    showCards();
  });

  function move(step: -1 | 1): void {
    if (selected === null) return;
    const from = cards[selected];
    const to = cards[selected + step];
    if (!from || !to) return;
    stop();
    // Times belong to the gaps, so they stay where they are.
    [from.frame.seconds, to.frame.seconds] = [to.frame.seconds, from.frame.seconds];
    cards[selected] = to;
    selected += step;
    cards[selected] = from;
    showCards();
    focusCard(selected);
  }
  earlierButton.addEventListener('click', () => move(-1));
  laterButton.addEventListener('click', () => move(1));

  removeButton.addEventListener('click', () => {
    if (selected === null) return;
    stop();
    const index = selected;
    cards.splice(index, 1);
    selected = null;
    showCards();
    if (cards.length) focusCard(Math.min(index, cards.length - 1));
    else addButton.focus();
  });

  // Playback

  function pause(): void {
    if (!playing) return;
    cancelAnimationFrame(playing);
    playing = 0;
    sync();
  }

  /** Pause and return the preview to the current settings. */
  function stop(): void {
    pause();
    hooks.leave();
  }

  function showTime(next: number): void {
    time = next;
    hooks.show(frames(), time);
    sync();
  }

  function play(): void {
    const length = timelineLength(frames());
    if (time >= length) time = 0;
    const start = performance.now() - time * 1000;
    // Follow the clock, so slow images skip steps and keep their timing.
    const step = () => {
      const elapsed = (performance.now() - start) / 1000;
      const next = loop.checked ? elapsed % length : Math.min(length, elapsed);
      playing = next < length ? requestAnimationFrame(step) : 0;
      showTime(next);
    };
    playing = requestAnimationFrame(step);
    sync();
  }

  playButton.addEventListener('click', () => (playing ? pause() : play()));
  loop.addEventListener('change', () => {
    stop();
    showCards();
  });
  scrubber.addEventListener('input', () => {
    pause();
    showTime(scrubber.valueAsNumber);
  });

  // Video

  async function startDownload(): Promise<void> {
    const current = new AbortController();
    download = current;
    pause();
    errorText.textContent = '';
    status.textContent = 'Preparing…';
    sync();
    let note = '';
    try {
      // Copied, so the timeline can be changed while the video is made.
      note = await hooks.download(
        structuredClone(frames()),
        loop.checked,
        (done) => (status.textContent = `${Math.floor(done * 100)}% done`),
        current.signal,
      );
    } catch {
      if (!current.signal.aborted) {
        errorText.textContent =
          'Your browser could not make the video. Try a recent version of Chrome, Edge or Safari, or fewer seconds.';
      }
    }
    download = null;
    status.textContent = note;
    sync();
  }
  downloadButton.addEventListener('click', () => {
    if (download) download.abort();
    else void startDownload();
  });

  sync();
  return {
    pause,
    changeImage() {
      pause();
      download?.abort();
      cards = cards.map(({ frame }) => createCard({ ...frame, crop: null }));
      showCards();
    },
  };
}
