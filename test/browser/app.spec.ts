import { readFile } from 'node:fs/promises';
import { expect, test as base, type Download, type Locator, type Page } from '@playwright/test';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import sharp from 'sharp';

/** Opens the app, and fails the test if the page reports an error. */
const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto('/');
    await expect(page.locator('#stats')).toContainText('960 × 720 px');
    await use(page);
    expect(errors).toEqual([]);
  },
});

const preview = (page: Page) => page.getByRole('img', { name: 'Halftone preview' });

/** A short code that changes when the preview does. Waits for a pending change to be drawn, which can take a while in CI. */
const fingerprint = (page: Page) =>
  preview(page).evaluate(async (canvas: HTMLCanvasElement) => {
    await new Promise(requestAnimationFrame);
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let hash = 0;
    for (let i = 0; i < data.length; i += 7) hash = (hash * 31 + data[i]!) | 0;
    return hash;
  });

async function expectPreviewChange(page: Page, action: () => Promise<unknown>): Promise<void> {
  const before = await fingerprint(page);
  await action();
  await expect.poll(() => fingerprint(page)).not.toBe(before);
}

async function download(page: Page, button: string): Promise<{ name: string; file: Buffer }> {
  const [result] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button, exact: true }).click(),
  ]);
  return { name: result.suggestedFilename(), file: await readFile(await result.path()) };
}

async function drag(page: Page, target: Locator, dx: number, dy: number): Promise<void> {
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#4488aa' } })
    .png()
    .toBuffer();

const openImage = async (page: Page, width: number, height: number, name = 'photo.png') =>
  page
    .getByLabel('Choose an image')
    .setInputFiles({ name, mimeType: 'image/png', buffer: await picture(width, height) });

test.describe('settings', () => {
  for (const [label, value, text] of [
    ['Brightness', '0.3', '+30'],
    ['Contrast', '-0.4', '−40'],
    ['Spacing', '14', '14 px'],
    ['Size', '0.8', '80%'],
    ['Grey printed in black', '0.5', '50%'],
    ['Misalignment', '6', '6 px'],
  ] as const) {
    test(`${label} changes the preview`, async ({ page }) => {
      const slider = page.getByRole('slider', { name: new RegExp(`^${label}`) });
      await expectPreviewChange(page, () => slider.fill(value));
      await expect(page.locator('.slider').filter({ has: slider }).locator('output')).toHaveText(text);
    });
  }

  test('an ink can be turned off and recoloured', async ({ page }) => {
    await expectPreviewChange(page, () => page.getByRole('checkbox', { name: 'Magenta' }).uncheck());
    await expectPreviewChange(page, () => page.getByLabel('Cyan ink colour').fill('#ff5500'));
    await expectPreviewChange(page, () => page.getByLabel('Paper').fill('#ffeecc'));
  });

  test('dials turn by dragging and with the keyboard', async ({ page }) => {
    const dial = page.getByRole('slider', { name: 'Cyan dot angle' });
    await expect(dial).toHaveAttribute('aria-valuenow', '15');
    await dial.focus();
    await expectPreviewChange(page, () => page.keyboard.press('ArrowUp'));
    await expect(dial).toHaveAttribute('aria-valuenow', '16');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await expect(dial).toHaveAttribute('aria-valuenow', '89');

    await page.keyboard.press('Home');
    await dial.scrollIntoViewIfNeeded();
    const box = (await dial.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x + 40, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y + 30, { steps: 4 });
    await page.mouse.up();
    await expect(dial).toHaveAttribute('aria-valuenow', '45');
  });

  test('misaligned inks can be shuffled', async ({ page }) => {
    const shuffle = page.getByRole('button', { name: 'Shuffle directions' });
    await expect(shuffle).toBeDisabled();
    await page.getByRole('slider', { name: /^Misalignment/ }).fill('10');
    await expectPreviewChange(page, () => shuffle.click());

    // Frames remember the directions they were saved with.
    const saved = await fingerprint(page);
    await page.getByRole('button', { name: 'Add frame' }).click();
    await expectPreviewChange(page, () => shuffle.click());
    await page.getByRole('button', { name: 'Frame 1', exact: true }).click();
    expect(await fingerprint(page)).toBe(saved);
  });

  test('reset brings back the original settings', async ({ page }) => {
    const before = await fingerprint(page);
    await page.getByRole('slider', { name: /^Spacing/ }).fill('20');
    await page.getByRole('radio', { name: 'My colours' }).check();
    await expect.poll(() => fingerprint(page)).not.toBe(before);
    await page.getByRole('button', { name: 'Reset settings' }).click();
    await expect.poll(() => fingerprint(page)).toBe(before);
    await expect(page.getByRole('radio', { name: 'CMYK' })).toBeChecked();
  });
});

test.describe('opening images', () => {
  test('shows the new image', async ({ page }) => {
    await openImage(page, 300, 200);
    await expect(page.locator('#stats')).toContainText('300 × 200 px');
  });

  test('shrinks very large images', async ({ page }) => {
    await openImage(page, 4000, 1000);
    await expect(page.locator('#stats')).toContainText('1600 × 400 px');
  });

  test('accepts a dropped file', async ({ page }) => {
    const bytes = [...(await picture(120, 80))];
    await page.evaluate((data) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(data)], 'dropped.png', { type: 'image/png' }));
      document.body.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    }, bytes);
    await expect(page.locator('#stats')).toContainText('120 × 80 px');
  });

  test('explains a file it cannot open, and recovers', async ({ page }) => {
    await page
      .getByLabel('Choose an image')
      .setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
    const error = page.locator('#error');
    await expect(error).toContainText('cannot open "broken.png"');
    await expect(page.locator('#stats')).toContainText('960 × 720 px');
    await openImage(page, 100, 100);
    await expect(error).toBeEmpty();
  });
});

test.describe('cropping', () => {
  test('keeps full detail, and can be changed, cancelled and removed', async ({ page }) => {
    await openImage(page, 4000, 1000);
    await expect(page.locator('#stats')).toContainText('1600 × 400 px');
    await page.getByRole('button', { name: 'Crop image' }).click();
    await expect(page.getByRole('button', { name: 'Download SVG', exact: true })).toBeDisabled();

    const area = (await page.locator('#cropper').boundingBox())!;
    await drag(page, page.getByRole('button', { name: 'Top left corner' }), area.width * 0.75, 0);
    await page.getByRole('button', { name: 'Apply crop' }).click();
    // A quarter of 4000 pixels. The shrunk copy would only have 400.
    const width = async () => Number((await page.locator('#stats').textContent())!.split(' ')[0]);
    await expect.poll(width).toBeLessThan(1020);
    expect(await width()).toBeGreaterThan(980);

    const cropped = await page.locator('#stats').textContent();
    await page.getByRole('button', { name: 'Change crop' }).click();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Escape');
    await expect(preview(page)).toBeVisible();
    expect(await page.locator('#stats').textContent()).toContain(cropped!.split(',')[0]!);

    await page.getByRole('button', { name: 'Remove crop' }).click();
    await expect(page.locator('#stats')).toContainText('1600 × 400 px');
  });

  test('works with the keyboard and stays inside the image', async ({ page }) => {
    await page.getByRole('button', { name: 'Crop image' }).click();
    const corner = page.getByRole('button', { name: 'Bottom right corner' });
    await corner.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
    await page.getByRole('group', { name: /Crop area/ }).focus();
    for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight');
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await expect(page.locator('#stats')).toContainText('864 × 720 px');
  });

  test('keeps a vertical crop at 9:16', async ({ page }) => {
    const vertical = page.getByRole('radio', { name: 'Vertical 9:16' });
    const corner = page.getByRole('button', { name: 'Bottom right corner' });
    await expect(vertical).toBeHidden();
    await page.getByRole('button', { name: 'Crop image' }).click();
    await vertical.check();
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await expect(page.locator('#stats')).toContainText('405 × 720 px');

    await page.getByRole('button', { name: 'Change crop' }).click();
    await expect(vertical).toBeChecked();
    await corner.focus();
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowUp');
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowDown');
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await expect(page.locator('#stats')).toContainText(/^36[45] × 648 px/);

    await page.getByRole('button', { name: 'Change crop' }).click();
    await drag(page, corner, 2000, 2000);
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await expect(page.locator('#stats')).toContainText('405 × 720 px');

    await page.getByRole('button', { name: 'Change crop' }).click();
    await page.getByRole('radio', { name: 'Any shape' }).check();
    await corner.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await expect(page.locator('#stats')).toContainText(/^50[12] × 720 px/);
  });
});

test.describe('custom inks', () => {
  const colors = (page: Page) =>
    page.locator('.ink input[type=color]').evaluateAll((inputs: HTMLInputElement[]) => inputs.map((i) => i.value));

  test('inks can be added up to 6 and removed down to 2', async ({ page }) => {
    await expectPreviewChange(page, () => page.getByRole('radio', { name: 'My colours' }).check());
    expect(await colors(page)).toEqual(['#0078bf', '#ff48b0', '#ffe800']);
    await expect(page.getByRole('slider', { name: /^Grey printed/ })).toBeHidden();

    const add = page.getByRole('button', { name: 'Add an ink' });
    for (let i = 0; i < 3; i++) await add.click();
    await expect(add).toBeDisabled();
    expect(new Set(await colors(page)).size).toBe(6);

    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Remove Ink 1' }).click();
    expect(await colors(page)).toHaveLength(2);
    await expect(page.getByRole('button', { name: /^Remove Ink/ })).toHaveCount(0);
  });

  test('finds colours in the image', async ({ page }) => {
    await page.getByRole('radio', { name: 'My colours' }).check();
    const before = await colors(page);
    await expectPreviewChange(page, () => page.getByRole('button', { name: 'Find colours in image' }).click());
    const found = await colors(page);
    expect(found).toHaveLength(3);
    expect(found).not.toEqual(before);
  });

  test('keeps custom inks while CMYK is in use', async ({ page }) => {
    await page.getByRole('radio', { name: 'My colours' }).check();
    await page.getByLabel('Ink 1 ink colour').fill('#123456');
    await page.getByRole('radio', { name: 'CMYK' }).check();
    expect(await colors(page)).toHaveLength(4);
    await page.getByRole('radio', { name: 'My colours' }).check();
    expect((await colors(page))[0]).toBe('#123456');
  });
});

test.describe('downloads', () => {
  test('SVG matches the preview', async ({ page }) => {
    await page.getByRole('slider', { name: /^Spacing/ }).fill('16');
    await page.getByRole('slider', { name: /^Misalignment/ }).fill('10');
    const { name, file } = await download(page, 'Download SVG');
    expect(name).toBe('sample-halftone.svg');
    expect(file.toString()).toContain('viewBox="0 0 960 720"');

    const shown = await preview(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL().split(',')[1]!);
    // Double density renders the SVG at the same size as the preview. Do that as a
    // separate step, because sharp would otherwise render it straight to 240 pixels.
    const rendered = await sharp(file, { density: 144 }).png().toBuffer();
    const shrink = (input: Buffer) => sharp(input).resize(240, 180, { fit: 'fill' }).removeAlpha().raw().toBuffer();
    const a = await shrink(rendered);
    const b = await shrink(Buffer.from(shown, 'base64'));
    const difference = a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length;
    expect(difference).toBeLessThan(2);
  });

  test('PNG has the chosen size and can be transparent', async ({ page }) => {
    await page.getByRole('radio', { name: 'PNG' }).check();
    await expect(page.getByLabel('Width')).toHaveValue('1920');
    await page.getByLabel('Width').fill('3000');
    await expect(page.getByLabel('Height')).toHaveValue('2250');
    await page.getByLabel('Transparent background').check();
    const { name, file } = await download(page, 'Download PNG');
    expect(name).toBe('sample-halftone.png');
    expect(await sharp(file).metadata()).toMatchObject({ format: 'png', width: 3000, height: 2250 });
    expect((await sharp(file).stats()).isOpaque).toBe(false);
  });

  test('JPG follows the height when that is typed', async ({ page }) => {
    await page.getByRole('radio', { name: 'JPG' }).check();
    await expect(page.getByLabel('Transparent background')).toBeHidden();
    await page.getByLabel('Height').fill('300');
    const { file } = await download(page, 'Download JPG');
    expect(await sharp(file).metadata()).toMatchObject({ format: 'jpeg', width: 400, height: 300 });
  });

  test('refuses sizes that are too large', async ({ page }) => {
    await page.getByRole('radio', { name: 'PNG' }).check();
    await page.getByLabel('Width').fill('99999');
    await expect(page.locator('#export-error')).toContainText('Choose a size from 1 to');
    await expect(page.getByRole('button', { name: 'Download PNG', exact: true })).toBeDisabled();
    // SVG has no pixel size, so it still works.
    await page.getByRole('radio', { name: 'SVG' }).check();
    await expect(page.getByRole('button', { name: 'Download SVG', exact: true })).toBeEnabled();
  });

  test('saves one file for each ink in use', async ({ page }) => {
    await page.getByRole('checkbox', { name: 'Yellow' }).uncheck();
    const files: Download[] = [];
    page.on('download', (file) => files.push(file));
    await page.getByRole('button', { name: 'Download each ink as SVG' }).click();
    await expect.poll(() => files.length).toBe(3);
    expect(files.map((file) => file.suggestedFilename()).sort()).toEqual([
      'sample-black.svg',
      'sample-cyan.svg',
      'sample-magenta.svg',
    ]);
  });
});

test.describe('animation', () => {
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
  const spacing = (page: Page) => page.getByRole('slider', { name: /^Spacing/ });
  const cards = (page: Page) => page.getByRole('button', { name: /^Frame \d+$/ });
  const scrubber = (page: Page) => page.getByRole('slider', { name: 'Time' });

  /** Add one frame for each spacing. */
  async function addFrames(page: Page, ...values: string[]): Promise<void> {
    for (const value of values) {
      await spacing(page).fill(value);
      await button(page, 'Add frame').click();
    }
    await expect(cards(page)).toHaveCount(values.length);
  }

  test('frames bring back their settings and can be updated, moved and removed', async ({ page }) => {
    await expect(button(page, 'Play')).toBeHidden();
    await addFrames(page, '10', '20', '30');
    await page.getByLabel('Seconds from frame 1 to frame 2').fill('5');

    await button(page, 'Frame 1').click();
    await expect(spacing(page)).toHaveValue('10');
    await spacing(page).fill('12');
    await button(page, 'Update frame').click();
    await button(page, 'Frame 3').click();
    await expect(spacing(page)).toHaveValue('30');

    await button(page, 'Move earlier').click();
    await expect(button(page, 'Frame 2')).toBeFocused();
    // Times stay in place when frames move.
    await expect(page.getByLabel('Seconds from frame 1 to frame 2')).toHaveValue('5');
    await button(page, 'Frame 3').click();
    await expect(spacing(page)).toHaveValue('20');

    await button(page, 'Frame 2').click();
    await button(page, 'Remove frame').click();
    await expect(cards(page)).toHaveCount(2);
    await button(page, 'Frame 1').click();
    await expect(spacing(page)).toHaveValue('12');
    await button(page, 'Frame 2').click();
    await expect(spacing(page)).toHaveValue('20');
  });

  test('frames keep their own inks and crop', async ({ page }) => {
    await button(page, 'Add frame').click();
    await page.getByRole('radio', { name: 'My colours' }).check();
    await page.getByRole('button', { name: 'Crop image' }).click();
    await expect(page.locator('#timeline')).toBeHidden();
    await page.getByRole('button', { name: 'Bottom right corner' }).focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await button(page, 'Add frame').click();

    await button(page, 'Frame 1').click();
    await expect(page.getByRole('radio', { name: 'CMYK' })).toBeChecked();
    await expect(page.locator('#stats')).toContainText('960 × 720 px');
    await button(page, 'Frame 2').click();
    await expect(page.getByRole('radio', { name: 'My colours' })).toBeChecked();
    await expect(page.locator('#stats')).toContainText('864 × 720 px');

    // Crops belong to the old image.
    await openImage(page, 300, 200);
    await button(page, 'Frame 2').click();
    await expect(page.locator('#stats')).toContainText('300 × 200 px');
  });

  test('the time slider shows settings between frames until something is edited', async ({ page }) => {
    // Spacing changes by equal ratios, so 20 is halfway.
    await addFrames(page, '10', '40');
    await spacing(page).fill('20');
    await expect(page.locator('#stats')).toContainText('SVG');
    const between = await fingerprint(page);
    await button(page, 'Frame 1').click();
    await expect.poll(() => fingerprint(page)).not.toBe(between);
    await scrubber(page).fill('1');
    expect(await fingerprint(page)).toBe(between);
    await expect(page.locator('#clock')).toHaveText('1.0 s / 2.0 s');

    // Downloads match what is on screen.
    const shown = (await download(page, 'Download SVG')).file.toString();
    await spacing(page).fill('20');
    await expect(page.locator('#stats')).toContainText('960 × 720 px');
    expect((await download(page, 'Download SVG')).file.toString()).toBe(shown);
  });

  test('plays to the end and stops', async ({ page }) => {
    await addFrames(page, '20', '30');
    const last = await (async () => {
      await expect(page.locator('#stats')).toContainText('SVG');
      return fingerprint(page);
    })();
    await page.getByLabel('Seconds from frame 1 to frame 2').fill('0.5');
    await button(page, 'Play').click();
    await expect(page.locator('#clock')).toHaveText('0.5 s / 0.5 s');
    await expect(button(page, 'Play')).toBeVisible();
    expect(await fingerprint(page)).toBe(last);
  });

  test('loops back to the first frame until paused', async ({ page }) => {
    await addFrames(page, '20', '30');
    await page.getByLabel('Seconds from frame 1 to frame 2').fill('0.3');
    const back = page.getByLabel('Seconds from frame 2 back to frame 1');
    await expect(back).toBeHidden();
    await page.getByRole('checkbox', { name: 'Loop' }).check();
    await back.fill('0.2');
    await expect(page.locator('#clock')).toHaveText('0.0 s / 0.5 s');

    await button(page, 'Frame 1').click();
    await expect(page.locator('#stats')).toContainText('SVG');
    const first = await fingerprint(page);
    await scrubber(page).fill('0.5');
    expect(await fingerprint(page)).toBe(first);

    await button(page, 'Play').click();
    await page.waitForTimeout(1500);
    await button(page, 'Pause').click();
    await expect(button(page, 'Play')).toBeVisible();

    await page.getByRole('checkbox', { name: 'Loop' }).uncheck();
    await expect(back).toBeHidden();
    await expect(page.locator('#clock')).toContainText('/ 0.3 s');
  });

  test('keeps times within range', async ({ page }) => {
    await addFrames(page, '20', '30');
    const seconds = page.getByLabel('Seconds from frame 1 to frame 2');
    await seconds.fill('0');
    await expect(seconds).toHaveAttribute('aria-invalid', 'true');
    await seconds.blur();
    await expect(seconds).toHaveValue('0.1');
    await expect(page.locator('#clock')).toContainText('/ 0.1 s');
  });

  test('downloads a video that can be cancelled', async ({ page }) => {
    // Some test browsers are built without any video encoder.
    const canEncode = await page.evaluate(async () => {
      if (!('VideoEncoder' in window)) return false;
      const size = { width: 1920, height: 1440, bitrate: 5e6, framerate: 30 };
      const checks = ['avc1.640032', 'vp09.00.50.08', 'av01.0.12M.08'].map((codec) =>
        VideoEncoder.isConfigSupported({ codec, ...size }).then(
          ({ supported }) => supported,
          () => false,
        ),
      );
      return (await Promise.all(checks)).some(Boolean);
    });
    test.skip(!canEncode, 'This browser cannot encode video');
    test.setTimeout(90_000);

    await addFrames(page, '20', '40');
    await page.getByLabel('Seconds from frame 1 to frame 2').fill('60');
    await button(page, 'Download MP4').click();
    await expect(page.locator('#video-status')).toContainText('% done');
    await button(page, 'Cancel video').click();
    await expect(button(page, 'Download MP4')).toBeVisible();
    await expect(page.locator('#video-error')).toBeEmpty();

    await page.getByLabel('Seconds from frame 1 to frame 2').fill('0.5');
    const video = async () => {
      const saved = page.waitForEvent('download', { timeout: 60_000 });
      await button(page, 'Download MP4').click();
      const result = await saved;
      expect(result.suggestedFilename()).toBe('sample-halftone.mp4');
      const input = new Input({
        source: new BufferSource(new Uint8Array(await readFile(await result.path()))),
        formats: ALL_FORMATS,
      });
      const track = (await input.getPrimaryVideoTrack())!;
      return {
        size: [await track.getDisplayWidth(), await track.getDisplayHeight()],
        pictures: (await track.computePacketStats()).packetCount,
        length: await input.computeDuration(),
      };
    };
    const single = await video();
    expect(single.size).toEqual([1920, 1440]);
    // 15 steps and the last frame, at 30 a second.
    expect(single.pictures).toBe(16);
    expect(single.length).toBeCloseTo(16 / 30, 1);

    // A vertical loop fills a phone screen, and does not show its first picture twice.
    await button(page, 'Frame 1').click();
    await page.getByRole('button', { name: 'Crop image' }).click();
    await page.getByRole('radio', { name: 'Vertical 9:16' }).check();
    await page.getByRole('button', { name: 'Apply crop' }).click();
    await button(page, 'Update frame').click();
    await page.getByRole('checkbox', { name: 'Loop' }).check();
    await page.getByLabel('Seconds from frame 2 back to frame 1').fill('0.5');
    const loop = await video();
    expect(loop.size).toEqual([1080, 1920]);
    expect(loop.pictures).toBe(30);
  });
});

test('explains when the browser cannot make videos', async ({ page }) => {
  await page.evaluate(() => Reflect.deleteProperty(window, 'VideoEncoder'));
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Add frame' }).click();
  await page.getByRole('button', { name: 'Download MP4' }).click();
  await expect(page.locator('#video-error')).toContainText('could not make the video');
  await expect(page.getByRole('button', { name: 'Download MP4' })).toBeEnabled();
});

test('fits a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(preview(page)).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Add frame' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
