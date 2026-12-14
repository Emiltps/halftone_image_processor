import { exportSize, type Size } from '../core/index.ts';

const FPS = 30;
const MAX_EDGE = 1920;
/** Several times more than usual for video, because moving dots blur easily. */
const BITS_PER_PIXEL = 0.8;

/** What Reels, Stories and TikTok show full screen. */
export const VERTICAL: Size = { width: 1080, height: 1920 };

/** Whether a picture is 9:16, give or take the rounding of its sides to whole pixels. */
export function isVertical({ width, height }: Size): boolean {
  return Math.abs(width - (height * VERTICAL.width) / VERTICAL.height) < 1.6;
}

/** Video size for an image: full size for 9:16, or its usual export size within Full HD, in the even numbers that encoders need. */
export function videoSize(image: Size): Size {
  if (isVertical(image)) return { ...VERTICAL };
  const { width, height } = exportSize(image);
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export interface VideoOptions {
  size: Size;
  /** Length in seconds. */
  length: number;
  /** The end is the same as the start, so leave it out. Showing it twice would make the loop stutter. */
  loop: boolean;
  /** Draw the picture for a time, at exactly the given size. */
  draw: (canvas: HTMLCanvasElement, time: number) => void;
  /** Called with the share that is done, 0 to 1. */
  onProgress: (done: number) => void;
  signal: AbortSignal;
}

export interface Video {
  file: Blob;
  /** False when the browser could not make H.264, which every player opens. */
  playsAnywhere: boolean;
}

/** Let the page respond. Timers would do, but browsers slow them down in background tabs. */
function breathe(): Promise<void> {
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(null);
  });
}

/** Encode an MP4 one picture at a time, so slow drawing never drops any. */
export async function createVideo({ size, length, loop, draw, onProgress, signal }: VideoOptions): Promise<Video> {
  // Large, and only needed here.
  const { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, Quality } =
    await import('mediabunny');
  const quality = new Quality({ bitrate: Math.round(size.width * size.height * FPS * BITS_PER_PIXEL) });
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { ...size, quality, frameRate: FPS });
  if (!codec) throw new Error('No video encoder');
  signal.throwIfAborted();

  const canvas = document.createElement('canvas');
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const source = new CanvasSource(canvas, { codec, quality });
  output.addVideoTrack(source, { frameRate: FPS });
  try {
    await output.start();
    const steps = Math.max(1, Math.round(length * FPS));
    // One more picture than there are steps, so the last keyframe is shown.
    const pictures = loop ? steps : steps + 1;
    for (let i = 0; i < pictures; i++) {
      await breathe();
      signal.throwIfAborted();
      draw(canvas, (i / steps) * length);
      await source.add(i / FPS, 1 / FPS);
      onProgress((i + 1) / pictures);
    }
    await output.finalize();
    signal.throwIfAborted();
  } catch (error) {
    if (output.state !== 'finalized') await output.cancel();
    throw error;
  } finally {
    canvas.width = canvas.height = 0;
  }
  return { file: new Blob([target.buffer!], { type: 'video/mp4' }), playsAnywhere: codec === 'avc' };
}
