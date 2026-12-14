import test from 'node:test';
import assert from 'node:assert/strict';
import { hexToLab, labToHex, kmeans, ditherToPalette, pixelate, targetSize, toRGBA } from '../src/pixelate.js';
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
