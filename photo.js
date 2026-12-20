export const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
export const mix = (a, b, amount) => a + (b - a) * amount;
export const rgb = (hex) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
export const luminance = (r, g, b) => (r * .2126 + g * .7152 + b * .0722) / 255;
export const smooth = (value) => { const x = clamp(value); return x * x * (3 - 2 * x); };
export function noise(x, y, seed = 0) {
  let hash = Math.imul(x + 111 * seed, 0x45d9f3b) ^ Math.imul(y - 47 * seed, 0x119de1f3);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967295;
}
export function surface(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
function centeredFrame(width, height, sourceWidth, sourceHeight, scale) {
  const w = sourceWidth * scale, h = sourceHeight * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}
export function contain(width, height, sourceWidth, sourceHeight) {
  const scale = Math.min(width / sourceWidth, height / sourceHeight);
  return centeredFrame(width,height,sourceWidth,sourceHeight,scale);
}
export function cover(width, height, sourceWidth, sourceHeight) {
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  return centeredFrame(width,height,sourceWidth,sourceHeight,scale);
}
export function imagePixels(image, width = image.naturalWidth, height = image.naturalHeight) {
  const canvas = surface(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);
  canvas.width = 1;
  return pixels;
}
export function alphaField(data, width, height, x, y) {
  const u = clamp(x * width - .5, 0, width - 1), v = clamp(y * height - .5, 0, height - 1);
  const col = Math.floor(u), row = Math.floor(v);
  const right = Math.min(width - 1, col + 1), bottom = Math.min(height - 1, row + 1);
  return mix(mix(data[row * width + col], data[row * width + right], u - col),
    mix(data[bottom * width + col], data[bottom * width + right], u - col), v - row);
}
export function photoSampler(pixels, mask, settings, frame, original = false) {
  const { width, height, data } = pixels;
  const { x, y, w, h } = frame;
  const { stencil, halftone, aging } = settings;
  const palette = settings.palette.map(rgb), inks = halftone.colors.slice(0, halftone.count).map(rgb);
  const native = settings.mode === 'original';
  const contrast = 2 ** (settings.contrast / 70);
  const steps = Math.round(mix(7, 2, stencil.simplify / 100)) - 1;
  const edge = mix(.24, .012, stencil.sharpness / 100);
  const cell = halftone.step;
  const sampledCells = new Map();
  function toneAt(u, v) {
    const index = (clamp(Math.floor(v * height), 0, height - 1) * width + clamp(Math.floor(u * width), 0, width - 1)) * 4;
    return clamp((luminance(data[index], data[index + 1], data[index + 2]) - .5) * contrast + .5);
  }
  function stencilTone(tone, px, py, speckles) {
    if (!stencil.on) return tone;
    const value = tone * steps;
    const level = Math.floor(value), fraction = value - level;
    const dither = speckles ? (noise(Math.floor(px), Math.floor(py), 9) - .5) * stencil.spray / 120 : 0;
    return (level + smooth((fraction - .5 + dither) / (2 * edge) + .5)) / steps;
  }
  function maskAlpha(u, v) {
    if (!mask) return 1;
    return alphaField(mask.data, mask.width, mask.height, u, v) / 255;
  }
  function sourceColor(u, v) {
    const i = (clamp(Math.floor(v * height), 0, height - 1) * width + clamp(Math.floor(u * width), 0, width - 1)) * 4;
    return [data[i], data[i+1], data[i+2]];
  }
  function sourceAlpha(u, v) {
    const i = (clamp(Math.floor(v * height), 0, height - 1) * width + clamp(Math.floor(u * width), 0, width - 1)) * 4;
    return data[i + 3] / 255;
  }
  function inkAt(col, row) {
    const key = row * 65536 + col;
    if (sampledCells.has(key)) return sampledCells.get(key);
    const centerX = (col + .5) * cell, centerY = (row + .5) * cell;
    const u = centerX / w, v = centerY / h;
    const raw = (toneAt(u, v) * 4 + toneAt(u - cell / w * .3, v) + toneAt(u + cell / w * .3, v)
      + toneAt(u, v - cell / h * .3) + toneAt(u, v + cell / h * .3)) / 8;
    const value = mix(raw, stencilTone(raw, centerX, centerY, false), .7);
    const tone = value * (inks.length - 1);
    const index = Math.min(inks.length - 2, Math.floor(tone));
    const radius = cell * halftone.size / 100 * mix(.68, .06, tone - index);
    const result = { index, radius, x: centerX, y: centerY };
    sampledCells.set(key, result);
    return result;
  }
  function colorAt(tone, channel) {
    if (settings.mode === 'gray' || native) return tone * 255;
    const position = tone * (palette.length - 1);
    const index = Math.min(palette.length - 2, Math.floor(position));
    return mix(palette[index][channel], palette[index + 1][channel], position - index);
  }
  function render(context, spec, kind = 'full') {
    const bounds = spec.region;
    const block = context.createImageData(bounds.w, bounds.h);
    const pxScale = spec.sx ?? spec.width / spec.documentWidth;
    const pyScale = spec.sy ?? spec.height / spec.documentHeight;
    const ox = spec.ox ?? 0, oy = spec.oy ?? 0;
    const pixelEdge = .6 / Math.min(pxScale, pyScale);
    const texture = aging.on && !original;
    const needsHalftone = halftone.on && !original;
    const effectsOnly = kind === 'effects';
    const placed = surface(bounds.w, bounds.h);
    const sourceContext = placed.getContext('2d', { willReadFrequently: true });
    sourceContext.setTransform(pxScale, 0, 0, pyScale, ox-bounds.x, oy-bounds.y);
    sourceContext.rect(0, 0, spec.documentWidth, spec.documentHeight);
    sourceContext.clip();
    sourceContext.drawImage(spec.image, x, y, w, h);
    const source = sourceContext.getImageData(0, 0, bounds.w, bounds.h).data;
    placed.width = 1;
    for (let cy = 0, output = 0; cy < bounds.h; cy++) {
      const py = (bounds.y + cy + .5 - oy) / pyScale - y;
      const v = py / h, paperY = Math.floor(py);
      for (let cx = 0; cx < bounds.w; cx++, output += 4) {
        const alpha = source[output + 3];
        if (!alpha) continue;
        const px = (bounds.x + cx + .5 - ox) / pxScale - x, u = px / w;
        const opacity = alpha * (original ? 1 : maskAlpha(u, v));
        if (opacity <= 0) continue;
        const paperX = Math.floor(px);
        const raw = clamp((luminance(source[output], source[output + 1], source[output + 2]) - .5) * contrast + .5);
        const tone = original ? raw : stencilTone(raw, px, py, true);
        let ink, dot = 0;
        if (needsHalftone && !effectsOnly) {
          ink = inkAt(Math.floor(px / cell), Math.floor(py / cell));
          const dx = Math.abs(px - ink.x), dy = Math.abs(py - ink.y);
          const distance = halftone.shape === 'line' ? dy : halftone.shape === 'square' ? Math.max(dx, dy) : Math.hypot(dx, dy);
          dot = smooth((ink.radius - distance) / (2 * pixelEdge) + .5);
        }
        let textureAmount = 0;
        if (texture) {
          const grain = (noise(paperX, paperY, 2) - .5) * aging.grain * 2.5;
          const fiber = (noise(Math.floor(px / 4 + py / 25), Math.floor(py / 2), 5) - .5) * aging.paper * .76;
          const fleck = noise(paperX, paperY, 7) > .97 ? aging.paper * .35 : 0;
          const wear = noise(Math.floor(px / 3), Math.floor(py / 3), 4) > .92 ? aging.scuff * 1.75 : 0;
          textureAmount = grain + fiber + fleck + wear;
        }
        const speckles = !original && stencil.on && (effectsOnly || needsHalftone)
          ? (tone - stencilTone(raw, px, py, false)) * 120
          : 0;
        textureAmount += speckles;
        if (effectsOnly) {
          const effect = textureAmount;
          const tint = effect >= 0 ? rgbPaper : rgbDark;
          block.data.set(tint, output);
          block.data[output + 3] = clamp(Math.abs(effect) / 145) * opacity;
          continue;
        }
        const tint = textureAmount >= 0 ? rgbPaper : rgbDark;
        const strength = clamp(Math.abs(textureAmount) / 145);
        for (let channel = 0; channel < 3; channel++) {
          let base = source[output + channel];
          if (!original) {
            base = native && !stencil.on ? clamp((base / 255 - .5) * contrast + .5) * 255 : colorAt(tone, channel);
            if (native && stencil.on) base = clamp(base / 255 + tone - luminance(source[output], source[output + 1], source[output + 2])) * 255;
          }
          if (ink) base = mix(inks[ink.index + 1][channel], inks[ink.index][channel], dot);
          block.data[output + channel] = mix(base, tint[channel], strength);
        }
        block.data[output + 3] = opacity;
      }
    }
    context.putImageData(block, 0, 0);
  }
  return { render, frame, inkAt, inks, toneAt, stencilTone, maskAlpha, sourceAlpha, sourceColor, steps };
}
const rgbPaper = [255, 243, 213], rgbDark = [17, 13, 17];
