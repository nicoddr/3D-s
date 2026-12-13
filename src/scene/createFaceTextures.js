import * as THREE from 'three';

const ALBEDO_SIZE = 1024;
const AUX_SIZE = 512;

/**
 * Standard 1-6 pip coordinates mapped inside the flat face safe zone [0.16, 0.84].
 */
export const PIP_LAYOUTS = {
  1: [[0.5, 0.5]],
  2: [
    [0.29, 0.71],
    [0.71, 0.29],
  ],
  3: [
    [0.27, 0.73],
    [0.5, 0.5],
    [0.73, 0.27],
  ],
  4: [
    [0.29, 0.29],
    [0.71, 0.29],
    [0.29, 0.71],
    [0.71, 0.71],
  ],
  5: [
    [0.28, 0.28],
    [0.72, 0.28],
    [0.5, 0.5],
    [0.28, 0.72],
    [0.72, 0.72],
  ],
  6: [
    [0.3, 0.25],
    [0.7, 0.25],
    [0.3, 0.5],
    [0.7, 0.5],
    [0.3, 0.75],
    [0.7, 0.75],
  ],
};

function makeCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function drawEmoticonBounded(ctx, emoticon, cx, cy, boxSize) {
  if (!emoticon?.image) return;
  const { image, bounds } = emoticon;
  const sx = bounds?.sx ?? 0;
  const sy = bounds?.sy ?? 0;
  const sw = bounds?.sw ?? (image.naturalWidth || image.width || 512);
  const sh = bounds?.sh ?? (image.naturalHeight || image.height || 512);

  const aspect = sw / sh;
  let dw = boxSize;
  let dh = boxSize;
  if (aspect >= 1) {
    dh = boxSize / aspect;
  } else {
    dw = boxSize * aspect;
  }

  ctx.drawImage(image, sx, sy, sw, sh, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
}

function createNoiseCanvas(size) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(size, size);
  const d = imgData.data;
  let seed = 1337;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const v = 115 + (seed % 27);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function createBrushedCanvas(size) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  let seed = 4242;
  for (let y = 0; y < size; y++) {
    seed = (seed * 16807) % 2147483647;
    const delta = (seed % 34) - 17;
    const v = Math.max(0, Math.min(255, 128 + delta));
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 1);
  }
  return canvas;
}

export class FaceTextureManager {
  constructor(maxAnisotropy = 8) {
    this.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
    this.noisePatternCanvas = createNoiseCanvas(128);
    this.brushedPatternCanvas = createBrushedCanvas(256);

    this.silhouetteCanvas = makeCanvas(AUX_SIZE);
    this.silhouetteCtx = this.silhouetteCanvas.getContext('2d');

    this.faces = Array.from({ length: 6 }, () => {
      const albedoCanvas = makeCanvas(ALBEDO_SIZE);
      const bumpCanvas = makeCanvas(AUX_SIZE);
      const roughCanvas = makeCanvas(AUX_SIZE);
      const maskCanvas = makeCanvas(AUX_SIZE);

      const map = new THREE.CanvasTexture(albedoCanvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = this.anisotropy;
      map.generateMipmaps = true;
      map.minFilter = THREE.LinearMipmapLinearFilter;

      const bumpMap = new THREE.CanvasTexture(bumpCanvas);
      bumpMap.anisotropy = this.anisotropy;

      const roughnessMap = new THREE.CanvasTexture(roughCanvas);
      roughnessMap.anisotropy = this.anisotropy;

      const maskMap = new THREE.CanvasTexture(maskCanvas);
      maskMap.anisotropy = this.anisotropy;

      return {
        albedoCanvas,
        albedoCtx: albedoCanvas.getContext('2d'),
        bumpCanvas,
        bumpCtx: bumpCanvas.getContext('2d'),
        roughCanvas,
        roughCtx: roughCanvas.getContext('2d'),
        maskCanvas,
        maskCtx: maskCanvas.getContext('2d'),
        map,
        bumpMap,
        roughnessMap,
        maskMap,
      };
    });
  }

  renderFace(faceIndex, { faceNumber, preset, displayMode, emoticon }) {
    const slot = this.faces[faceIndex];
    if (!slot) return;

    this.#paintAlbedo(slot, faceNumber, preset, displayMode, emoticon);
    this.#paintSilhouette(faceNumber, displayMode, emoticon);
    this.#paintBump(slot, faceNumber, preset, displayMode);
    this.#paintRoughness(slot, preset);
    this.#paintMask(slot, preset);

    slot.map.needsUpdate = true;
    slot.bumpMap.needsUpdate = true;
    slot.roughnessMap.needsUpdate = true;
    slot.maskMap.needsUpdate = true;
  }

  #paintAlbedo(slot, faceNumber, preset, displayMode, emoticon) {
    const ctx = slot.albedoCtx;
    const S = ALBEDO_SIZE;
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = preset.canvasBaseColor;
    ctx.fillRect(0, 0, S, S);

    // Subtle directional brushed sheen for gold
    if (preset.id === 'gold') {
      ctx.save();
      ctx.globalAlpha = 0.08;
      ctx.drawImage(this.brushedPatternCanvas, 0, 0, S, S);
      ctx.restore();
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (displayMode === 'pips') {
      const coords = PIP_LAYOUTS[faceNumber] || PIP_LAYOUTS[1];
      const pipRadius = faceNumber === 1 ? S * 0.125 : S * 0.096;
      const emoteBox = pipRadius * 1.66;

      for (const [nx, ny] of coords) {
        const cx = nx * S;
        const cy = ny * S;

        // Subtle recessed concave dish behind each miniature emoticon
        ctx.save();
        const dishGrad = ctx.createRadialGradient(
          cx - pipRadius * 0.24,
          cy - pipRadius * 0.24,
          pipRadius * 0.1,
          cx,
          cy,
          pipRadius * 1.08,
        );
        dishGrad.addColorStop(0, preset.pipDishDark);
        dishGrad.addColorStop(0.75, preset.pipDishMid);
        dishGrad.addColorStop(1, preset.pipDishHighlight);

        ctx.beginPath();
        ctx.arc(cx, cy, pipRadius, 0, Math.PI * 2);
        ctx.fillStyle = dishGrad;
        ctx.fill();

        // Crisp subtle bevel ring
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = preset.pipDishHighlight;
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.shadowColor = preset.stickerShadow;
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        drawEmoticonBounded(ctx, emoticon, cx, cy, emoteBox);
        ctx.restore();
      }
      return;
    }

    // Single Large Emoticon mode
    const boxSize = S * 0.62;
    ctx.save();
    ctx.shadowColor = preset.stickerShadow;
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 6;
    drawEmoticonBounded(ctx, emoticon, S * 0.5, S * 0.5, boxSize);
    ctx.restore();
  }

  #paintSilhouette(faceNumber, displayMode, emoticon) {
    const ctx = this.silhouetteCtx;
    const S = AUX_SIZE;
    ctx.clearRect(0, 0, S, S);
    if (!emoticon?.image) return;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (displayMode === 'pips') {
      const coords = PIP_LAYOUTS[faceNumber] || PIP_LAYOUTS[1];
      const pipRadius = faceNumber === 1 ? S * 0.125 : S * 0.096;
      const emoteBox = pipRadius * 1.66;
      for (const [nx, ny] of coords) {
        drawEmoticonBounded(ctx, emoticon, nx * S, ny * S, emoteBox);
      }
    } else {
      drawEmoticonBounded(ctx, emoticon, S * 0.5, S * 0.5, S * 0.62);
    }
  }

  #paintBump(slot, faceNumber, preset, displayMode) {
    const ctx = slot.bumpCtx;
    const S = AUX_SIZE;
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);

    if (preset.id === 'gold') {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(this.brushedPatternCanvas, 0, 0, S, S);
      ctx.restore();
    } else if (preset.id === 'crystal') {
      ctx.save();
      ctx.globalAlpha = 0.24;
      const pattern = ctx.createPattern(this.noisePatternCanvas, 'repeat');
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, S, S);
      }
      ctx.restore();
    }

    if (displayMode === 'pips') {
      const coords = PIP_LAYOUTS[faceNumber] || PIP_LAYOUTS[1];
      const pipRadius = faceNumber === 1 ? S * 0.125 : S * 0.096;
      for (const [nx, ny] of coords) {
        const cx = nx * S;
        const cy = ny * S;
        const grad = ctx.createRadialGradient(cx, cy, pipRadius * 0.15, cx, cy, pipRadius * 1.05);
        grad.addColorStop(0, '#222222');
        grad.addColorStop(0.72, '#484848');
        grad.addColorStop(0.95, '#969696');
        grad.addColorStop(1, '#808080');
        ctx.beginPath();
        ctx.arc(cx, cy, pipRadius * 1.06, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
      }
    } else {
      // Micro-embossed sticker lamination edge
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'brightness(0) invert(0.56)';
      ctx.drawImage(this.silhouetteCanvas, 0, 0);
      ctx.restore();
    }
  }

  #paintRoughness(slot, preset) {
    const ctx = slot.roughCtx;
    const S = AUX_SIZE;
    const bodyRough = Math.round(THREE.MathUtils.clamp(preset.roughness, 0.03, 0.95) * 255);
    ctx.fillStyle = `rgb(${bodyRough},${bodyRough},${bodyRough})`;
    ctx.fillRect(0, 0, S, S);

    if (preset.id === 'gold') {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.drawImage(this.brushedPatternCanvas, 0, 0, S, S);
      ctx.restore();
    } else if (preset.id === 'crystal') {
      ctx.save();
      ctx.globalAlpha = 0.35;
      const pattern = ctx.createPattern(this.noisePatternCanvas, 'repeat');
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, S, S);
      }
      ctx.restore();
    }

    // Paint glossy enamel roughness (0.14 => ~36) over emoticon artwork
    ctx.save();
    const enamel = document.createElement('canvas');
    enamel.width = S;
    enamel.height = S;
    const eCtx = enamel.getContext('2d');
    eCtx.drawImage(this.silhouetteCanvas, 0, 0);
    eCtx.globalCompositeOperation = 'source-in';
    eCtx.fillStyle = 'rgb(36, 36, 36)';
    eCtx.fillRect(0, 0, S, S);
    ctx.drawImage(enamel, 0, 0);
    ctx.restore();
  }

  #paintMask(slot, preset) {
    const ctx = slot.maskCtx;
    const S = AUX_SIZE;

    if (preset.useMaskMap === 'transmission') {
      // Clear glass body = 255, opaque sticker ink = 14
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, S, S);

      const blocker = makeCanvas(S);
      const bCtx = blocker.getContext('2d');
      bCtx.drawImage(this.silhouetteCanvas, 0, 0);
      bCtx.globalCompositeOperation = 'source-in';
      bCtx.fillStyle = 'rgb(14, 14, 14)';
      bCtx.fillRect(0, 0, S, S);
      ctx.drawImage(blocker, 0, 0);
    } else if (preset.useMaskMap === 'metalness') {
      // Metallic gold body = 242, non-metallic colorful enamel sticker = 16
      ctx.fillStyle = 'rgb(242, 242, 242)';
      ctx.fillRect(0, 0, S, S);

      const enamel = makeCanvas(S);
      const eCtx = enamel.getContext('2d');
      eCtx.drawImage(this.silhouetteCanvas, 0, 0);
      eCtx.globalCompositeOperation = 'source-in';
      eCtx.fillStyle = 'rgb(16, 16, 16)';
      eCtx.fillRect(0, 0, S, S);
      ctx.drawImage(enamel, 0, 0);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, S, S);
    }
  }

  dispose() {
    for (const slot of this.faces) {
      slot.map.dispose();
      slot.bumpMap.dispose();
      slot.roughnessMap.dispose();
      slot.maskMap.dispose();
    }
  }
}
