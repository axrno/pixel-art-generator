import test from 'node:test';
import assert from 'node:assert/strict';
import { hexToLab, labToHex, kmeans, ditherToPalette, pixelate, targetSize, toRGBA, resampleDepth, atmosphere } from '../src/pixelate.js';
import { PRESETS } from '../src/palettes.js';

const solid = (w, h, [r, g, b]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([r, g, b, 255], i * 4);
  return { data, width: w, height: h };
};

test('oklab round-trips hex', () => {
  for (const hex of PRESETS.woodblock.colors) assert.equal(labToHex(hexToLab(hex)), hex);
});

test('targetSize keeps aspect and never upscales', () => {
  assert.deepEqual(targetSize(4000, 2000, 200), [200, 100]);
  assert.deepEqual(targetSize(100, 50, 200), [100, 50]);
});

test('kmeans copes with fewer distinct colours than k', () => {
  const lab = new Float32Array([0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 0]);
  assert.ok(kmeans(lab, 6).length >= 1);
});

test('a 50/50 mix of two palette colours dithers to a checkerboard', () => {
  const a = hexToLab('#222033'), b = hexToLab('#9eacb6');
  const mid = a.map((v, i) => (v + b[i]) / 2);
  const w = 4, h = 4, lab = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) lab.set(mid, i * 3);
  const idx = ditherToPalette(lab, w, h, [a, b], { spread: 1, pairPenalty: 0 });
  const ones = idx.reduce((s, v) => s + v, 0);
  assert.equal(ones, 8);
  for (let y = 0; y < h; y++) for (let x = 0; x < w - 1; x++) assert.notEqual(idx[y * w + x], idx[y * w + x + 1]);
});

test('pixelate end to end: only palette indices, right size', () => {
  const img = solid(800, 400, [120, 90, 60]);
  for (const style of ['print', 'painterly']) {
    for (const palette of [null, PRESETS.autumn.colors]) {
      const r = pixelate(img, { style, palette });
      assert.equal(r.indices.length, r.width * r.height);
      assert.ok(Math.max(...r.indices) < r.palette.length);
      assert.equal(toRGBA(r).length, r.width * r.height * 4);
    }
  }
});

// Depth map with a top-to-bottom ramp: top rows far (small values), bottom rows near.
const rampDepth = (w, h) => ({ data: Uint8Array.from({ length: w * h }, (_, i) => Math.round((255 * Math.floor(i / w)) / (h - 1))), width: w, height: h });

test('resampleDepth turns "larger = nearer" into farness 0..1', () => {
  const far = resampleDepth(rampDepth(10, 50), 5, 5);
  assert.ok(far[0] > 0.9, 'top row is far');
  assert.ok(far[20] < 0.1, 'bottom row is near');
  assert.ok(resampleDepth({ data: new Uint8Array(16).fill(7), width: 4, height: 4 }, 2, 2).every(Number.isFinite), 'flat depth gives no NaN');
});

test('atmosphere fades far pixels toward the haze colour and leaves near ones alone', () => {
  const sky = hexToLab('#cedbf9'), ground = hexToLab('#769371');
  const n = 20, lab = new Float32Array(n * 3), far = new Float32Array(n);
  for (let i = 0; i < n; i++) { far[i] = i / (n - 1); lab.set(i === n - 1 ? sky : ground, i * 3); }
  const out = atmosphere(lab, far, { haze: 0.5, desat: 0.4, cool: 0.04 });
  assert.deepEqual(Array.from(out.subarray(0, 3)), Array.from(lab.subarray(0, 3)), 'nearest pixel unchanged');
  const k = (n - 2) * 3; // far ground pixel moves toward sky lightness
  assert.ok(Math.abs(out[k] - sky[0]) < Math.abs(lab[k] - sky[0]));
});

test('pixelate accepts a depth map of any size', () => {
  const img = solid(640, 360, [90, 120, 80]);
  for (const style of ['print', 'painterly']) {
    const r = pixelate(img, { style, depth: rampDepth(64, 36) });
    assert.ok(Math.max(...r.indices) < r.palette.length);
  }
});
