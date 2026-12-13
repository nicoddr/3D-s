# Studio Dice — Interactive 3D Emoticon Die

An interactive, Apple-inspired Glassmorphism 3D Dice web application powered by **Three.js**, **cannon-es**, and the **Web Audio API**, packaged as a **single self-contained `index.html`** file that runs **directly without any web server** (double-click [`index.html`](./index.html) or open it via `file://`) and deploys effortlessly to **GitHub Pages**.

## Serverless Standalone Usage

- Open [`index.html`](./index.html) directly in Chrome, Edge, Safari, or Firefox — no local server, no `node_modules`, and no extra files required.
- All JavaScript, CSS, and the 9 default emoticons from [`Emot/`](./Emot) are bundled inline inside `index.html`.
- You can also import extra custom sticker images at any time directly inside the running app via **Choose Die → Emoticons → `+ Add`**.

## Highlights

- **Photographic White Cyclorama Studio:** Procedural HDRI softbox environment map, three-point studio lighting, soft shadows, height-reactive contact AO, and seamless planar floor reflections.
- **Five Luxury Die Finishes:** *Porcelain White*, *Frosted Crystal*, *Obsidian Matte*, *Brushed Gold*, and *Translucent Acrylic* with physically based clearcoat, transmission, and micro-surface roughness/bump maps.
- **Custom Emoticon Faces (`Emot/`):**
  - **Single Emoticon Mode:** Centered, alpha-balanced high-resolution emoticon artwork on faces 1–6.
  - **Pip Layout Mode:** Classic 1–6 dice pip layouts with miniature emoticons nestled inside subtle recessed dishes.
- **Real-Time Physics & Sensory Polish:** Weighted `cannon-es` rigid-body roll dynamics (`Roll` button, `Space`, or tapping the 3D die), spin trail particles, floor impact shockwaves, winning-face specular shimmer, procedural material-aware foley audio (`M` to mute), and mobile haptic feedback.

## Rebuilding From Source (Optional)

If you modify files in `src/` or add/remove permanent images in [`Emot/`](./Emot):

```bash
npm install
npm run build
```

This regenerates the single-file standalone [`index.html`](./index.html) and `dist/index.html` with all assets inlined. For live development with hot reload:

```bash
npm run dev
```

## Deploying to GitHub Pages

1. Push this repository to GitHub (default branch `main`).
2. In your repository settings, open **Settings → Pages** and set **Source** to **GitHub Actions** (or deploy directly from the root branch since `index.html` is already self-contained).
3. The included workflow [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) automatically builds and publishes `./dist` (`index.html`) on every push to `main`.
