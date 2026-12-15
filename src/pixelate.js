// Pure pixel-art engine: no DOM. Works on {data: Uint8ClampedArray RGBA, width, height}.
// Pipeline: area-downscale (linear light) -> OKLab -> edge-preserving smooth -> levels
//           -> atmosphere (if a depth map is given) -> palette (k-means or preset)
//           -> pair-mix ordered dither -> despeckle -> palette indices.

export const STYLES = {
  // First reference set: few colours, crisp 2-colour checker dithering.
  print:     { longSide: 200, autoColors: 7,  smooth: 1, ditherSpread: 1.4, pairPenalty: 0.6, sat: 0.85,
               atmo: { haze: 0.3, desat: 0.15, cool: 0.015, flatten: 0.5 } },
  // Trailer: richer palette, flat painterly clusters, dither only in narrow transitions.
  painterly: { longSide: 320, autoColors: 24, smooth: 1, ditherSpread: 2.0, pairPenalty: 1.0, sat: 0.85,
               atmo: { haze: 0.35, desat: 0.15, cool: 0.02, flatten: 0.8 } },
};

// ---------- colour ----------
const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSrgb = (c) => {
  c = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
};
const LIN = new Float32Array(256).map((_, i) => toLin(i));

export function linToOklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

export function oklabToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ];
}

export function hexToLab(hex) {
  const n = parseInt(hex.slice(1), 16);
  return linToOklab(LIN[n >> 16], LIN[(n >> 8) & 255], LIN[n & 255]);
}

export const labToHex = (lab) => '#' + oklabToRgb(...lab).map((v) => v.toString(16).padStart(2, '0')).join('');

// ---------- geometry ----------
export function targetSize(w, h, longSide) {
  if (Math.max(w, h) <= longSide) return [w, h];
  const s = longSide / Math.max(w, h);
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

// Box-filter downscale in linear light; returns Float32Array of OKLab triples.
export function downscaleToLab(img, w, h) {
  const { data, width: sw, height: sh } = img;
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * sh) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * sw) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0, i = (yy * sw + x0) * 4; xx < x1; xx++, i += 4) {
          r += LIN[data[i]]; g += LIN[data[i + 1]]; b += LIN[data[i + 2]]; n++;
        }
      }
      const lab = linToOklab(r / n, g / n, b / n);
      out.set(lab, (y * w + x) * 3);
    }
  }
  return out;
}

// Kuwahara filter: flattens texture into painterly patches while keeping edges.
export function kuwahara(lab, w, h, r) {
  if (r <= 0) return lab;
  const out = new Float32Array(lab.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let bestVar = Infinity, bL = 0, bA = 0, bB = 0;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        let sL = 0, sL2 = 0, sA = 0, sB = 0, n = 0;
        for (let j = 0; j <= r; j++) {
          const yy = Math.min(h - 1, Math.max(0, y + dy * j));
          for (let i = 0; i <= r; i++) {
            const xx = Math.min(w - 1, Math.max(0, x + dx * i));
            const k = (yy * w + xx) * 3, L = lab[k];
            sL += L; sL2 += L * L; sA += lab[k + 1]; sB += lab[k + 2]; n++;
          }
        }
        const v = sL2 / n - (sL / n) ** 2;
        if (v < bestVar) { bestVar = v; bL = sL / n; bA = sA / n; bB = sB / n; }
      }
      const k = (y * w + x) * 3;
      out[k] = bL; out[k + 1] = bA; out[k + 2] = bB;
    }
  }
  return out;
}

function percentile(lab, p) {
  const Ls = new Float32Array(lab.length / 3);
  for (let i = 0; i < Ls.length; i++) Ls[i] = lab[i * 3];
  Ls.sort();
  return Ls[Math.min(Ls.length - 1, Math.floor(p * Ls.length))];
}

// Remap lightness so the image's 2nd..98th percentile spans [lo, hi] (blended by amount); scale chroma.
export function levels(lab, lo, hi, sat, amount = 1) {
  const p0 = percentile(lab, 0.02), p1 = percentile(lab, 0.98);
  const span = Math.max(1e-4, p1 - p0);
  const out = new Float32Array(lab.length);
  for (let i = 0; i < lab.length; i += 3) {
    const t = Math.min(1, Math.max(0, (lab[i] - p0) / span));
    out[i] = lab[i] + amount * (lo + t * (hi - lo) - lab[i]);
    out[i + 1] = lab[i + 1] * sat;
    out[i + 2] = lab[i + 2] * sat;
  }
  return out;
}

// ---------- depth ----------
// depth: {data, width, height}, larger value = nearer (Depth Anything's inverse-depth output).
// Returns "farness" per target pixel in 0 (nearest) .. 1 (farthest), robust to outliers.
export function resampleDepth(depth, w, h) {
  const { data, width: sw, height: sh } = depth;
  const far = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * sh) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * sw) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / w));
      let sum = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { sum += data[yy * sw + xx]; n++; }
      far[y * w + x] = sum / n;
    }
  }
  const sorted = far.slice().sort();
  const lo = sorted[Math.floor(0.02 * (sorted.length - 1))], hi = sorted[Math.floor(0.98 * (sorted.length - 1))];
  const span = Math.max(1e-6, hi - lo);
  for (let i = 0; i < far.length; i++) far[i] = 1 - Math.min(1, Math.max(0, (far[i] - lo) / span));
  return far;
}

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Aerial perspective: distant land fades toward the colour of the farthest region (sky/fog),
// loses some chroma and drifts cool (blue-violet), like the trailer's misty backgrounds.
// The far plateau itself (usually sky) is left alone so sunsets keep their colour.
export function atmosphere(lab, far, { haze, desat, cool }) {
  const thr = far.slice().sort()[Math.floor(0.9 * (far.length - 1))];
  let hL = 0, hA = 0, hB = 0, n = 0;
  for (let i = 0; i < far.length; i++) if (far[i] >= thr) { hL += lab[i * 3]; hA += lab[i * 3 + 1]; hB += lab[i * 3 + 2]; n++; }
  hL /= n; hA /= n; hB /= n;
  const out = new Float32Array(lab.length);
  for (let i = 0; i < far.length; i++) {
    const f = smoothstep(0.5, 0.97, far[i]) * (1 - smoothstep(0.93, 0.99, far[i]));
    const k = i * 3, m = haze * f, c = 1 - desat * f;
    out[k] = lab[k] + m * (hL - lab[k]);
    out[k + 1] = (lab[k + 1] + m * (hA - lab[k + 1])) * c + 0.3 * cool * f;
    out[k + 2] = (lab[k + 2] + m * (hB - lab[k + 2])) * c - cool * f;
  }
  return out;
}

// ---------- palette ----------
function rng(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const d2 = (p, i, c) => (p[i] - c[0]) ** 2 + (p[i + 1] - c[1]) ** 2 + (p[i + 2] - c[2]) ** 2;

// Deterministic k-means++ in OKLab. Returns array of [L,a,b].
export function kmeans(lab, k, iters = 12) {
  const n = lab.length / 3, rand = rng(42);
  const step = Math.max(1, Math.floor(n / 20000)); // sample for seeding
  const cents = [Array.from(lab.subarray(0, 3))];
  const dist = new Float32Array(n).fill(Infinity);
  while (cents.length < Math.min(k, n)) {
    let total = 0;
    const c = cents[cents.length - 1];
    for (let i = 0; i < n; i += step) { dist[i] = Math.min(dist[i], d2(lab, i * 3, c)); total += dist[i]; }
    if (total === 0) break; // fewer distinct colours than k
    let r = rand() * total, pick = 0;
    for (let i = 0; i < n; i += step) { r -= dist[i]; if (r <= 0) { pick = i; break; } }
    cents.push(Array.from(lab.subarray(pick * 3, pick * 3 + 3)));
  }
  const assign = new Uint16Array(n);
  for (let it = 0; it < iters; it++) {
    const sums = cents.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < cents.length; c++) { const d = d2(lab, i * 3, cents[c]); if (d < bd) { bd = d; best = c; } }
      assign[i] = best;
      const s = sums[best]; s[0] += lab[i * 3]; s[1] += lab[i * 3 + 1]; s[2] += lab[i * 3 + 2]; s[3]++;
    }
    cents.forEach((c, j) => { const s = sums[j]; if (s[3]) { c[0] = s[0] / s[3]; c[1] = s[1] / s[3]; c[2] = s[2] / s[3]; } });
  }
  return cents;
}

// ---------- dithering ----------
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

// Each pixel is approximated as a mix of the best PAIR of palette colours (penalising
// pairs far apart), then the mix ratio picks one of the pair via a Bayer threshold.
// This gives the clean two-tone checker/dot patterns of hand-made pixel art.
export function ditherToPalette(lab, w, h, pal, { spread, pairPenalty, chromaWeight = 1, spreadMap = null }) {
  const P = pal.map(([L, a, b]) => [L, a * chromaWeight, b * chromaWeight]);
  const pairs = [];
  for (let i = 0; i < P.length; i++) {
    for (let j = i + 1; j < P.length; j++) {
      const d = [P[j][0] - P[i][0], P[j][1] - P[i][1], P[j][2] - P[i][2]];
      const len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      // Mixing across hues reads as noise; mixing across tones reads as shading.
      const pen = pairPenalty * (d[0] ** 2 + 4 * (d[1] ** 2 + d[2] ** 2));
      if (len2 > 0) pairs.push({ i, j, d, len2, pen });
    }
  }
  const out = new Uint8Array(w * h);
  const p = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 3;
      p[0] = lab[k]; p[1] = lab[k + 1] * chromaWeight; p[2] = lab[k + 2] * chromaWeight;
      let bestErr = Infinity, bi = 0, bj = 0, bt = 0;
      for (let c = 0; c < P.length; c++) { const e = d2(p, 0, P[c]); if (e < bestErr) { bestErr = e; bi = bj = c; } }
      for (const { i, j, d, len2, pen } of pairs) {
        const ci = P[i];
        let t = ((p[0] - ci[0]) * d[0] + (p[1] - ci[1]) * d[1] + (p[2] - ci[2]) * d[2]) / len2;
        if (t <= 0 || t >= 1) continue; // endpoints already covered by single-colour pass
        const e = (p[0] - ci[0] - t * d[0]) ** 2 + (p[1] - ci[1] - t * d[1]) ** 2 + (p[2] - ci[2] - t * d[2]) ** 2
          + pen * t * (1 - t);
        if (e < bestErr) { bestErr = e; bi = i; bj = j; bt = t; }
      }
      const sp = spreadMap ? spread * spreadMap[y * w + x] : spread;
      const t = Math.min(1, Math.max(0, (bt - 0.5) * sp + 0.5));
      out[y * w + x] = t > BAYER4[(y & 3) * 4 + (x & 3)] ? bj : bi;
    }
  }
  return out;
}

// ---------- top level ----------
// opts: { style: 'print'|'painterly', palette: null (auto) | ['#hex', ...],
//         depth: null | {data, width, height} (larger = nearer) }
// returns { width, height, indices: Uint8Array, palette: ['#hex', ...] }
export function pixelate(img, { style = 'print', palette = null, depth = null } = {}) {
  const S = STYLES[style];
  const [w, h] = targetSize(img.width, img.height, S.longSide);
  const base = downscaleToLab(img, w, h);
  const far = depth && resampleDepth(depth, w, h);
  let lab = kuwahara(base, w, h, S.smooth);
  if (far) {
    // Distant areas get simplified harder: blend toward a wider Kuwahara by farness.
    const flat = kuwahara(base, w, h, S.smooth + 1);
    for (let i = 0; i < lab.length; i++) lab[i] += far[(i / 3) | 0] * (flat[i] - lab[i]);
  }

  let palLab;
  if (palette) {
    palLab = palette.map(hexToLab);
    const Ls = palLab.map((c) => c[0]);
    lab = levels(lab, Math.min(...Ls), Math.max(...Ls), S.sat);
    if (far) lab = atmosphere(lab, far, S.atmo);
  } else {
    lab = levels(lab, 0.18, 0.95, S.sat, 0.35); // gentle: keep the photo's mood, deepen shadows a bit
    if (far) lab = atmosphere(lab, far, S.atmo); // before k-means so the palette gets haze tones
    // Cluster with hue weighted up, so small accent colours (blue hills, red leaves) survive.
    const CW = 2.5, weighted = lab.map((v, i) => (i % 3 ? v * CW : v));
    palLab = kmeans(weighted, S.autoColors).map(([L, a, b]) => [L, a / CW, b / CW]);
  }
  const indices = ditherToPalette(lab, w, h, palLab, {
    spread: S.ditherSpread,
    pairPenalty: S.pairPenalty,
    chromaWeight: palette ? 0.6 : 1, // presets: match tone first, hue second
    spreadMap: far && far.map((f) => 1 + S.atmo.flatten * f), // less dither in the distance
  });
  return { width: w, height: h, indices: despeckle(indices, w, h), palette: palette ?? palLab.map(labToHex) };
}

// Replace pixels whose colour appears nowhere else in their 5x5 window (stray specks)
// with the most common colour around them. Checker and 25% dot patterns survive.
export function despeckle(idx, w, h) {
  const out = idx.slice();
  const counts = new Uint16Array(256);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = idx[y * w + x];
      let same = 0;
      for (let dy = -2; dy <= 2 && !same; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx; if ((dx || dy) && xx >= 0 && xx < w && idx[yy * w + xx] === c) { same = 1; break; }
        }
      }
      if (same) continue;
      counts.fill(0);
      let best = c, bestN = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if ((dx || dy) && yy >= 0 && yy < h && xx >= 0 && xx < w) {
          const n = ++counts[idx[yy * w + xx]];
          if (n > bestN) { bestN = n; best = idx[yy * w + xx]; }
        }
      }
      out[y * w + x] = best;
    }
  }
  return out;
}

// indices + hex palette -> RGBA bytes
export function toRGBA({ width, height, indices, palette }) {
  const rgb = palette.map((h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; });
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < indices.length; i++) {
    const c = rgb[indices[i]];
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
  }
  return out;
}
