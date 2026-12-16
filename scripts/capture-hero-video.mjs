#!/usr/bin/env node
/**
 * Records the short looping videos the home page plays over each chapter's poster while the live
 * 3D stage loads (public/hero/plant-<step>-<theme><suffix>.webm), so the plant is moving about a
 * second after the page opens, in whichever chapter the visitor has scrolled to, instead of only
 * once the 3D is ready.
 *
 * The video is taken straight from the live stage's canvas (same camera, same picture), so the
 * hand-over to the live 3D is a cross-fade between two near-identical frames. Its last second is
 * cross-faded into its first, so it loops without a jump.
 *
 *   npm run build && npx next start -p 3011       # in one terminal
 *   BASE_URL=http://localhost:3011 npm run video:hero
 *
 * Regenerate them with the posters (npm run posters:hero) whenever the plant's look or a chapter
 * camera (HERO_CAMERA_PRESETS* in src/lib/cover/story.ts) changes. SHAPES=wide,narrow,portrait,
 * THEMES=dark,light and STEPS=overview,r100,e100,v102,t101 pick a subset. The opening loop is 8 s
 * (SECONDS), the later chapters 6 s (CHAPTER_SECONDS): a visitor passes through them faster. Uses the machine's GPU when it has one (smooth
 * motion needs a real frame rate); set SOFTWARE=1 to force software rendering.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3001';
const OUT_DIR = path.resolve(process.env.OUT_DIR ?? 'public/hero');
const SECONDS = Number(process.env.SECONDS ?? 8); // opening loop length
const CHAPTER_SECONDS = Number(process.env.CHAPTER_SECONDS ?? 6);
const STEPS = process.env.STEPS?.split(',') ?? ['overview', 'r100', 'e100', 'v102', 't101'];
const FADE = 1; // seconds of the loop's end cross-faded into its start
const FPS = 30;

// Screen shapes and their files match the posters (scripts/capture-hero-posters.mjs) and the
// framing queries in src/lib/cover/story.ts. Every frame is encoded at the same quality (VP9
// quantizer, 0 best to 63 worst): with a bit-rate target the first frames come out soft, and the
// loop would visibly sharpen each time it restarts.
const SHAPES = {
  wide: { viewport: { width: 1440, height: 900 }, suffix: '' },
  narrow: { viewport: { width: 1366, height: 1024 }, suffix: '-narrow' },
  portrait: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    suffix: '-portrait',
  },
};
const QUANTIZER = Number(process.env.QUANTIZER ?? 34);
const onlyShapes = process.env.SHAPES?.split(',');
const themes = process.env.THEMES?.split(',') ?? ['dark', 'light'];

const browser = await chromium.launch({
  args: process.env.SOFTWARE
    ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : // Headless Chromium falls back to software rendering unless told to use the GPU, and the
      // home stage can stall for seconds there, which would freeze the take.
      ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
});
await mkdir(OUT_DIR, { recursive: true });

try {
  for (const [shape, { suffix, ...contextOptions }] of Object.entries(SHAPES)) {
    if (onlyShapes && !onlyShapes.includes(shape)) continue;
    for (const theme of themes) {
      const context = await browser.newContext(contextOptions);
      await context.addInitScript((t) => localStorage.setItem('theme', t), theme);
      const page = await context.newPage();
      page.on('console', (m) => console.log(`  [${shape}/${theme}] ${m.text()}`));
      // ?hud=0 hides the copy, scrim and header and always mounts the live stage.
      await page.goto(`${BASE_URL}/?hud=0`, { waitUntil: 'load' });
      await page.waitForSelector('canvas', { timeout: 60_000 });
      await page.waitForTimeout(8_000); // shaders compiled, first glides settled

      for (const step of STEPS) {
        // Same scroll anchor as the posters (and storyAnchorScrollY in ProcessXCover.tsx), so the
        // camera sits exactly where the live stage will be when it takes over in this chapter.
        await page.evaluate((id) => {
          const card = document.querySelector(`[data-step="${id}"] article`);
          if (!card || id === 'overview') {
            window.scrollTo({ top: 0, behavior: 'instant' });
            return;
          }
          let top = 0;
          for (let el = card; el; el = el.offsetParent) top += el.offsetTop;
          const vh = window.innerHeight;
          const y = window.innerWidth < 1024 ? top + card.offsetHeight - vh * 0.94 : top + card.offsetHeight / 2 - vh / 2;
          window.scrollTo({ top: y, behavior: 'instant' });
        }, step);
        await page.waitForTimeout(4_000); // the camera eases in over about a second

        const seconds = step === 'overview' ? SECONDS : CHAPTER_SECONDS;
        const dataUrl = await page.evaluate(recordLoop, { seconds, fade: FADE, fps: FPS, quantizer: QUANTIZER });
        const file = path.join(OUT_DIR, `plant-${step}-${theme}${suffix}.webm`);
        const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
        await writeFile(file, bytes);
        console.log(`${path.relative(process.cwd(), file)}  ${(bytes.length / 1e6).toFixed(2)} MB`);
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}

/** Runs in the page: samples the stage canvas at `fps`, then encodes a seamless loop to WebM. */
async function recordLoop({ seconds, fade, fps, quantizer }) {
  const canvas = document.querySelector('canvas');
  const probe = document.createElement('canvas').getContext('webgl2');
  const glInfo = probe?.getExtension('WEBGL_debug_renderer_info');
  console.log(`renderer: ${glInfo ? probe.getParameter(glInfo.UNMASKED_RENDERER_WEBGL) : 'unknown'}`);
  const W = canvas.width;
  const H = canvas.height;
  const loopFrames = Math.round(seconds * fps);
  const fadeFrames = Math.round(fade * fps);
  const needed = loopFrames + fadeFrames;

  // 1. Sample: in a frame callback that runs after the stage has drawn, snapshot its canvas
  //    whenever the clock passes the next 1/fps mark, and store it as a high-quality JPEG.
  const encoder = new OffscreenCanvas(W, H);
  const ectx = encoder.getContext('2d');
  const frames = new Array(needed);
  let queue = Promise.resolve();
  await new Promise((resolve, reject) => {
    // A take normally lasts `needed / fps` seconds; much longer means the stage stopped drawing.
    const limit = setTimeout(
      () => reject(new Error(`the stage stopped drawing (got ${next} of ${needed} frames); is it on a real GPU?`)),
      (needed / fps) * 4000 + 10_000,
    );
    let t0 = null;
    let next = 0;
    const tick = (now) => {
      if (t0 === null) t0 = now;
      while (next < needed && ((now - t0) * fps) / 1000 >= next) {
        const index = next;
        const shot = createImageBitmap(canvas);
        queue = queue.then(async () => {
          const bmp = await shot;
          ectx.drawImage(bmp, 0, 0);
          bmp.close();
          frames[index] = await encoder.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
        });
        next += 1;
      }
      if (next < needed) requestAnimationFrame(tick);
      else {
        clearTimeout(limit);
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });
  await queue;
  console.log(`sampled ${needed} frames at ${W}x${H}`);

  // 2. Encode: build each output frame in a 2D canvas (the frames after the loop's end cross-fade
  //    over its start, so the last frame flows into the first) and encode it with WebCodecs at an
  //    exact timestamp, so the result is exactly `seconds` long however slow this machine is.
  const out = new OffscreenCanvas(W, H);
  const octx = out.getContext('2d');
  const chunks = [];
  let failed = null;
  const config = { codec: 'vp09.00.10.08', width: W, height: H, bitrateMode: 'quantizer', framerate: fps, latencyMode: 'quality' };
  const support = await VideoEncoder.isConfigSupported(config);
  if (!support.supported) throw new Error('VP9 encoding is not supported in this browser');
  const venc = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ data, key: chunk.type === 'key', ms: Math.round(chunk.timestamp / 1000) });
    },
    error: (e) => (failed = e),
  });
  venc.configure(config);
  const frameUs = 1e6 / fps;
  for (let i = 0; i < loopFrames; i++) {
    octx.globalAlpha = 1;
    if (i < fadeFrames) {
      // Frame i shows the take's continuation (frame loopFrames + i) giving way to frame i.
      const after = await createImageBitmap(frames[loopFrames + i]);
      octx.drawImage(after, 0, 0);
      after.close();
      octx.globalAlpha = i / fadeFrames;
    }
    const bmp = await createImageBitmap(frames[i]);
    octx.drawImage(bmp, 0, 0);
    bmp.close();
    const vf = new VideoFrame(out, { timestamp: Math.round(i * frameUs), duration: Math.round(frameUs) });
    venc.encode(vf, { keyFrame: i % (fps * 2) === 0, vp9: { quantizer } });
    vf.close();
    while (venc.encodeQueueSize > 4 && !failed) await new Promise((r) => setTimeout(r, 5));
    if (failed) throw failed;
    if (i % fps === 0) console.log(`encoded ${i}/${loopFrames} frames`);
  }
  await venc.flush();
  venc.close();
  if (failed) throw failed;

  // 3. Mux into a minimal WebM: header, segment info with the duration, one VP9 track, and one
  //    cluster per keyframe of SimpleBlocks.
  const enc = new TextEncoder();
  const id = (n) => { const b = []; while (n > 0) { b.unshift(n & 0xff); n = Math.floor(n / 256); } return b; };
  const vint = (n) => { // EBML size, 8 bytes (0x01 marker): simple and always valid
    const b = [0x01]; for (let k = 6; k >= 0; k--) b.push(Math.floor(n / 2 ** (8 * k)) & 0xff); return b; };
  const uint = (n) => { const b = []; do { b.unshift(n & 0xff); n = Math.floor(n / 256); } while (n > 0); return b; };
  const el = (eid, ...parts) => { const body = parts.flatMap((p) => (p instanceof Uint8Array ? Array.from(p) : p)); return [...id(eid), ...vint(body.length), ...body]; };
  const float64 = (x) => { const dv = new DataView(new ArrayBuffer(8)); dv.setFloat64(0, x); return Array.from(new Uint8Array(dv.buffer)); };
  const header = el(0x1a45dfa3, el(0x4286, uint(1)), el(0x42f7, uint(1)), el(0x42f2, uint(4)), el(0x42f3, uint(8)),
    el(0x4282, Array.from(enc.encode('webm'))), el(0x4287, uint(4)), el(0x4285, uint(2)));
  const info = el(0x1549a966, el(0x2ad7b1, uint(1_000_000)), el(0x4d80, Array.from(enc.encode('processx-capture'))),
    el(0x5741, Array.from(enc.encode('processx-capture'))), el(0x4489, float64(seconds * 1000)));
  const tracks = el(0x1654ae6b, el(0xae, el(0xd7, uint(1)), el(0x73c5, uint(1)), el(0x83, uint(1)),
    el(0x86, Array.from(enc.encode('V_VP9'))), el(0x23e383, uint(Math.round(frameUs * 1000))),
    el(0xe0, el(0xb0, uint(W)), el(0xba, uint(H)))));
  const clusters = [];
  let cur = null;
  for (const c of chunks) {
    if (c.key || !cur) { cur = { start: c.ms, blocks: [] }; clusters.push(cur); }
    const rel = c.ms - cur.start;
    cur.blocks.push(el(0xa3, [0x81, (rel >> 8) & 0xff, rel & 0xff, c.key ? 0x80 : 0x00], c.data));
  }
  const body = [...info, ...tracks, ...clusters.flatMap((cl) => el(0x1f43b675, el(0xe7, uint(cl.start)), ...cl.blocks))];
  const segment = [...id(0x18538067), ...vint(body.length), ...body];
  const blob = new Blob([new Uint8Array(header), new Uint8Array(segment)], { type: 'video/webm' });
  return await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}
