import { pixelate, toRGBA } from './pixelate.js';
import { PRESETS } from './palettes.js';

const $ = (id) => document.getElementById(id);
const MAX_SRC = 1600; // working resolution cap; output is ≤320px so more is wasted time
const UPSCALE_TARGET = 2000; // long side of the "upscaled" export, in screen pixels

let source = null; // ImageData of the loaded photo
let result = null;
let fileBase = 'pixel-art';

for (const [key, p] of Object.entries(PRESETS)) $('preset').add(new Option(p.name, key));

const opt = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

function showSwatches(colors) {
  $('swatches').replaceChildren(...colors.map((c) => Object.assign(document.createElement('i'), { style: `background:${c}`, title: c })));
}
const refreshPresetSwatches = () => showSwatches(opt('palmode') === 'preset' ? PRESETS[$('preset').value].colors : []);
$('preset').addEventListener('change', () => { document.querySelector('input[name="palmode"][value="preset"]').checked = true; refreshPresetSwatches(); });
document.querySelectorAll('input[name="palmode"]').forEach((r) => r.addEventListener('change', refreshPresetSwatches));

async function load(file) {
  if (!file || !file.type.startsWith('image/')) return alert('Please choose an image file.');
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { return alert('Could not read that image. Try a JPG or PNG.'); }
  const s = Math.min(1, MAX_SRC / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * s), Math.round(bmp.height * s));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  source = ctx.getImageData(0, 0, c.width, c.height);

  const img = new Image();
  img.src = URL.createObjectURL(file);
  img.alt = 'Original image';
  $('srcBox').replaceChildren(img);
  $('srcInfo').textContent = `${bmp.width}×${bmp.height}`;
  fileBase = file.name.replace(/\.[^.]+$/, '') || 'pixel-art';
  $('go').disabled = false;
  generate();
}

function generate() {
  if (!source) return;
  const palette = opt('palmode') === 'preset' ? PRESETS[$('preset').value].colors : null;
  result = pixelate(source, { style: opt('style'), palette });
  const c = $('out');
  c.width = result.width; c.height = result.height;
  c.getContext('2d').putImageData(new ImageData(toRGBA(result), result.width, result.height), 0, 0);
  c.hidden = false;
  c.setAttribute('aria-label', `Pixel art version, ${result.width} by ${result.height} pixels`);
  $('outInfo').textContent = `${result.width}×${result.height} · ${result.palette.length} colours`;
  showSwatches(result.palette);
  $('dlNative').disabled = $('dlLarge').disabled = false;
}

function download(scale) {
  const src = $('out');
  const c = document.createElement('canvas');
  c.width = src.width * scale; c.height = src.height * scale;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false; // keep hard pixel edges
  ctx.drawImage(src, 0, 0, c.width, c.height);
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${fileBase}-${opt('style')}${scale > 1 ? `-x${scale}` : ''}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

$('file').addEventListener('change', (e) => load(e.target.files[0]));
$('go').addEventListener('click', generate);
$('dlNative').addEventListener('click', () => download(1));
$('dlLarge').addEventListener('click', () => download(Math.max(2, Math.round(UPSCALE_TARGET / Math.max(result.width, result.height)))));

addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('dragging'); load(e.dataTransfer.files[0]); });
