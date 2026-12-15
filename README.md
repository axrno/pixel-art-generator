# Pixel Image Gen

Turns a photo into pixel art in two styles: **Print** (limited palettes, checker dithering, woodblock-print feel) and **Painterly** (richer muted colour, soft clusters, inspired by the Wild n Chill trailer). Runs fully in the browser.

```bash
npm start   # then open http://localhost:5173
npm test
```

- `src/pixelate.js` – the engine (pure functions, no DOM): downscale → smooth → atmosphere → palette → pair dithering → despeckle.
- `src/depth-worker.js` – runs [Depth Anything V2 small](https://huggingface.co/onnx-community/depth-anything-v2-small) in a Web Worker via transformers.js. The model (~27 MB) downloads on first use and is cached by the browser.
- `src/palettes.js` – preset palettes sampled from reference artwork.
- `src/app.js` + `index.html` – the browser UI.

Style tuning lives in `STYLES` at the top of `src/pixelate.js`.

## Depth-aware rendering

With **Atmospheric depth** on, a depth map drives:

- **Aerial perspective:** distant land fades toward the sky/fog colour, loses some saturation and shifts cool. The sky itself is left alone.
- **Simplification by distance:** far areas get a stronger Kuwahara (edge-preserving) blur, so they read as flat painted shapes.
- **Less dithering in the distance:** dither spread grows with distance.

The flat result shows instantly and updates when the depth map is ready. Use the **depth map** button above the original to see what the model estimated.
