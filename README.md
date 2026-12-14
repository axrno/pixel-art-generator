# Pixel Image Gen

Turns a photo into pixel art in two styles: **Print** (limited palettes, checker dithering, woodblock-print feel) and **Painterly** (richer muted colour, soft clusters, inspired by the Wild n Chill trailer). Runs fully in the browser.

```bash
npm start   # then open http://localhost:5173
npm test
```

- `src/pixelate.js` – the engine (pure functions, no DOM): downscale → smooth → palette → pair dithering → despeckle.
- `src/palettes.js` – preset palettes sampled from reference artwork.
- `src/app.js` + `index.html` – the browser UI.

Style tuning lives in `STYLES` at the top of `src/pixelate.js`.
