import { clamp, mix, noise, rgb, surface } from './photo.js';

const tokens = /[a-df-zA-DF-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi;
const counts = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const interpolate = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const reflect = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
const circleAngle = (x, y, u, v) => Math.atan2(x * v - y * u, x * u + y * v);

function arcPoints(start, end, values, step) {
  let [rx, ry, rotation, large, sweep] = values;
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || !distance(start, end)) return [end];
  const angle = rotation * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const hx = (start[0] - end[0]) / 2, hy = (start[1] - end[1]) / 2;
  const x = cos * hx + sin * hy, y = -sin * hx + cos * hy;
  const factor = Math.max(1, Math.hypot(x / rx, y / ry));
  rx *= factor; ry *= factor;
  const q = (x / rx) ** 2 + (y / ry) ** 2;
  const d = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (1 - q) / q));
  const cx = d * rx * y / ry, cy = -d * ry * x / rx;
  const ux = (x - cx) / rx, uy = (y - cy) / ry;
  const vx = (-x - cx) / rx, vy = (-y - cy) / ry;
  const initial = Math.atan2(uy, ux);
  let delta = circleAngle(ux, uy, vx, vy);
  if (sweep && delta < 0) delta += Math.PI * 2;
  if (!sweep && delta > 0) delta -= Math.PI * 2;
  const length = clamp(Math.ceil(Math.abs(delta) * Math.max(rx, ry) / step), 6, 500);
  const result = [];
  for (let i = 1; i < length; i++) {
    const theta = initial + delta * i / length;
    const px = cx + rx * Math.cos(theta), py = cy + ry * Math.sin(theta);
    result.push([(start[0] + end[0]) / 2 + cos * px - sin * py, (start[1] + end[1]) / 2 + sin * px + cos * py]);
  }
  result.push(end);
  return result;
}

export function parsePath(input, step = 2) {
  const values = input.match(tokens) || [];
  const contours = [];
  let cursor = 0, cmd = '', previous = '', pos = [0, 0], first = pos, handle = pos, current;
  while (cursor < values.length) {
    if (/^[a-z]$/i.test(values[cursor])) cmd = values[cursor++];
    if (!cmd) throw new Error('Неполные данные контура SVG.');
    const type = cmd.toUpperCase(), relative = cmd !== type, count = counts[type];
    if (count === undefined || cursor + count > values.length) throw new Error('Неподдерживаемая команда SVG.');
    const args = values.slice(cursor, cursor + count).map(Number);
    if (args.some((value) => !Number.isFinite(value))) throw new Error('Некорректный контур SVG.');
    cursor += count;
    const point = (i) => [args[i] + (relative ? pos[0] : 0), args[i + 1] + (relative ? pos[1] : 0)];
    if (type === 'M') {
      pos = point(0); first = pos;
      current = [pos]; contours.push(current);
      cmd = relative ? 'l' : 'L';
    } else {
      if (!current) throw new Error('Контур SVG должен начинаться с команды M.');
      let end;
      if (type === 'A') {
        end = point(5);
        for (const p of arcPoints(pos, end, args, step)) current.push(p);
      } else if ('CSQT'.includes(type)) {
        const cubic = type === 'C' || type === 'S';
        const reflected = (cubic ? 'CS' : 'QT').includes(previous) && previous ? reflect(pos, handle) : pos;
        const a = (type === 'C' || type === 'Q') ? point(0) : reflected;
        const b = type === 'C' ? point(2) : type === 'S' ? point(0) : a;
        end = point(count - 2);
        const pieces = clamp(Math.ceil((distance(pos, a) + distance(a, b) + distance(b, end)) / step), 4, 500);
        for (let i = 1; i <= pieces; i++) {
          const t = i / pieces, p = interpolate(pos, a, t);
          if (cubic) {
            const q = interpolate(a, b, t), r = interpolate(b, end, t);
            current.push(interpolate(interpolate(p, q, t), interpolate(q, r, t), t));
          } else {
            current.push(interpolate(p, interpolate(a, end, t), t));
          }
        }
        handle = b;
      } else {
        end = type === 'H' ? [args[0] + (relative ? pos[0] : 0), pos[1]]
          : type === 'V' ? [pos[0], args[0] + (relative ? pos[1] : 0)]
          : type === 'Z' ? first : point(0);
        const pieces = clamp(Math.ceil(distance(pos, end) / step), 1, 500);
        for (let i = 1; i <= pieces; i++) current.push(interpolate(pos, end, i / pieces));
        if (type === 'Z') cmd = '';
      }
      pos = end;
    }
    previous = type;
  }
  return contours.filter((line) => line.length > 2);
}

function transformList(value) {
  let matrix = new DOMMatrix();
  for (const match of (value || '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const numbers = (match[2].match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) || []).map(Number);
    const [x, y, z] = numbers;
    const operations = {
      matrix: () => numbers.length === 6 ? matrix.multiply(new DOMMatrix(numbers)) : matrix,
      translate: () => matrix.translate(x, y ?? 0),
      scale: () => matrix.scale(x, y ?? x),
      rotate: () => matrix.translate(y ?? 0, z ?? 0).rotate(x).translate(-(y ?? 0), -(z ?? 0)),
      skewX: () => matrix.skewX(x),
      skewY: () => matrix.skewY(x)
    };
    if (numbers.length) matrix = operations[match[1]]();
  }
  return matrix;
}

function shapeData(element) {
  const n = (key) => parseFloat(element.getAttribute(key)) || 0;
  const tag = element.localName;
  if (tag === 'path') return element.getAttribute('d');
  if (tag === 'polygon' || tag === 'polyline') return 'M' + (element.getAttribute('points') || '') + 'Z';
  if (tag === 'rect') {
    const x = n('x'), y = n('y'), w = n('width'), h = n('height');
    const rx = Math.min(w / 2, n('rx') || n('ry')), ry = Math.min(h / 2, n('ry') || n('rx'));
    if (!w || !h) return '';
    if (!rx || !ry) return `M${x},${y}h${w}v${h}h${-w}Z`;
    return `M${x+rx},${y}h${w-2*rx}a${rx},${ry} 0 0 1 ${rx},${ry}v${h-2*ry}a${rx},${ry} 0 0 1 ${-rx},${ry}h${2*rx-w}a${rx},${ry} 0 0 1 ${-rx},${-ry}v${2*ry-h}a${rx},${ry} 0 0 1 ${rx},${-ry}Z`;
  }
  if (tag === 'ellipse' || tag === 'circle') {
    const x = n('cx'), y = n('cy'), rx = n('rx') || n('r'), ry = n('ry') || n('r');
    return rx && ry ? `M${x-rx},${y}a${rx},${ry} 0 1 0 ${2*rx},0a${rx},${ry} 0 1 0 ${-2*rx},0Z` : '';
  }
  return '';
}

export function readLettering(source) {
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (xml.documentElement.localName !== 'svg' || xml.querySelector('parsererror')) throw new Error('Выберите корректный файл SVG.');
  const root = xml.documentElement;
  const box = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const size = Math.max(box[2] || parseFloat(root.getAttribute('width')) || 512, box[3] || parseFloat(root.getAttribute('height')) || 512);
  const groups = [];
  const bounds = { x: Infinity, y: Infinity, r: -Infinity, b: -Infinity };
  function add(element, matrix, fill, rule, visited) {
    const style = element.getAttribute('style') || '';
    const prop = (key) => style.match(new RegExp('(?:^|;)\\s*' + key + '\\s*:\\s*([^;]+)'))?.[1].trim() || element.getAttribute(key);
    if (prop('display') === 'none' || prop('visibility') === 'hidden' || prop('opacity') === '0') return;
    matrix = matrix.multiply(transformList(prop('transform')));
    fill = prop('fill') || fill;
    rule = prop('fill-rule') || rule;
    if (element.localName === 'use') {
      const href = element.getAttribute('href') || element.getAttribute('xlink:href') || '';
      const target = href.startsWith('#') ? xml.getElementById(href.slice(1)) : null;
      if (target && !visited.has(target)) add(target, matrix.translate(parseFloat(element.getAttribute('x')) || 0, parseFloat(element.getAttribute('y')) || 0), fill, rule, new Set([...visited, target]));
      return;
    }
    if (['svg', 'g', 'symbol', 'a'].includes(element.localName)) {
      for (const child of element.children) add(child, matrix, fill, rule, visited);
      return;
    }
    if (fill === 'none') return;
    const data = shapeData(element);
    if (!data) return;
    const contours = parsePath(data, size / 380).map((points) => points.map(([x,y]) => {
      const p = matrix.transformPoint({ x, y });
      bounds.x = Math.min(bounds.x, p.x); bounds.y = Math.min(bounds.y, p.y);
      bounds.r = Math.max(bounds.r, p.x); bounds.b = Math.max(bounds.b, p.y);
      return [p.x, p.y];
    }));
    if (contours.length) groups.push({ contours, rule: rule === 'evenodd' ? rule : 'nonzero' });
  }
  add(root, new DOMMatrix(), 'black', 'nonzero', new Set());
  const width = bounds.r - bounds.x, height = bounds.b - bounds.y;
  if (!groups.length || !Number.isFinite(width) || !Number.isFinite(height) || width < .00001 || height < .00001) {
    throw new Error('SVG без залитых контуров. В Figma преобразуйте надпись в контуры и повторите экспорт.');
  }
  for (const group of groups) group.contours = group.contours.map((contour) => contour.map(([x, y]) => [(x - bounds.x) / width, (y - bounds.y) / height]));
  return { groups, width, height };
}

export function gridPoints(cells) {
  return Array.from({ length: (cells + 1) ** 2 }, (_, i) => [i % (cells + 1) / cells, Math.floor(i / (cells + 1)) / cells]);
}
function projector(corners) {
  const [a, b, c, d] = corners;
  const x1 = b[0] - d[0], x2 = c[0] - d[0], x3 = a[0] - b[0] - c[0] + d[0];
  const y1 = b[1] - d[1], y2 = c[1] - d[1], y3 = a[1] - b[1] - c[1] + d[1];
  const det = x1 * y2 - x2 * y1;
  const p = det ? (x3 * y2 - x2 * y3) / det : 0, q = det ? (x1 * y3 - x3 * y1) / det : 0;
  const valid = p > -.95 && q > -.95 && p + q > -.95 && Math.abs(det) > .006;
  return (u,v) => {
    if (!valid) return interpolate(interpolate(a,b,u), interpolate(c,d,u), v);
    const k = 1 + p*u + q*v;
    return [(a[0] + ((1+p)*b[0]-a[0])*u + ((1+q)*c[0]-a[0])*v)/k,
      (a[1] + ((1+p)*b[1]-a[1])*u + ((1+q)*c[1]-a[1])*v)/k];
  };
}
export function warpFunction(points, cells) {
  const stride = cells + 1, last = points.length - 1;
  const map = projector([points[0], points[cells], points[last - cells], points[last]]);
  const rest = gridPoints(cells);
  const offsets = points.map((p, i) => [p[0] - rest[i][0], p[1] - rest[i][1]]);
  offsets[0] = offsets[cells] = offsets[last - cells] = offsets[last] = [0,0];
  return (u,v) => {
    const x = u * cells, y = v * cells, i = Math.min(cells - 1, Math.max(0, Math.floor(x))), j = Math.min(cells - 1, Math.max(0, Math.floor(y)));
    const top = j * stride + i, lower = top + stride;
    const local = interpolate(interpolate(offsets[top], offsets[top+1], x-i),
      interpolate(offsets[lower], offsets[lower+1], x-i), y-j);
    const p = map(u,v);
    return [p[0] + local[0], p[1] + local[1]];
  };
}

export function textGeometry(lettering, controls, width, height) {
  const { x, y, scale, angle, grid, cells } = controls;
  const w = width * scale / 100, h = w * lettering.height / lettering.width;
  const theta = angle * Math.PI / 180, cos = Math.cos(theta), sin = Math.sin(theta);
  const originX = width * x / 100, originY = height * y / 100;
  const warp = warpFunction(grid, cells);
  function position(u, v) {
    const [px,py] = warp(u,v);
    const p = (px-.5)*w, q = (py-.5)*h;
    return [originX + cos * p - sin * q, originY + sin * p + cos * q];
  }
  function unrotate(dx, dy) {
    return [(dx * cos + dy * sin) / w, (-dx * sin + dy * cos) / h];
  }
  const groups = lettering.groups.map(({ contours, rule }) => ({ contours: contours.map((c) => c.map(([u,v]) => position(u,v))), rule }));
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const group of groups) for (const contour of group.contours) for (const [px,py] of contour) {
    x1 = Math.min(x1,px); y1 = Math.min(y1,py); x2 = Math.max(x2,px); y2 = Math.max(y2,py);
  }
  return { groups, position, unrotate, bounds: { x: x1, y: y1, w: x2-x1, h: y2-y1 } };
}

export function vectorData(contours) {
  const n = (value) => Math.round(value * 1000) / 1000;
  return contours.map((points) => points.map(([x,y], i) => (i ? 'L' : 'M') + n(x) + ',' + n(y)).join('') + 'Z').join('');
}
export function textPaths(groups, color) {
  return groups.map(({ contours, rule }) => '<path fill="' + color + '" fill-rule="' + rule + '" d="' + vectorData(contours) + '"/>').join('');
}

export function textPainter(geometry, settings) {
  const paths = geometry.groups.map(({ contours, rule }) => ({ path: new Path2D(vectorData(contours)), rule }));
  const pale = [255,249,227], dark = [17,11,24];
  const radius = settings.glow ? settings.radius : 0;
  function render(context, spec, kind = 'full') {
    const { region, width, height, documentWidth, documentHeight } = spec;
    const sx = spec.sx ?? width / documentWidth, sy = spec.sy ?? height / documentHeight;
    const ox = spec.ox ?? 0, oy = spec.oy ?? 0;
    const spread = Math.max(radius, settings.soft);
    const pad = Math.ceil(spread * Math.max(sx,sy) * 3 + 2);
    const temp = surface(region.w + pad*2, region.h + pad*2);
    const ctx = temp.getContext('2d', { willReadFrequently: true });
    const effectsOnly = kind === 'effects';
    function draw(color, blur = 0) {
      ctx.setTransform(sx, 0, 0, sy, pad - region.x + ox, pad - region.y + oy);
      ctx.fillStyle = color;
      if (blur) ctx.filter = 'blur(' + blur * Math.sqrt(sx*sy) + 'px)';
      for (const {path,rule} of paths) ctx.fill(path, rule);
      ctx.filter = 'none';
      ctx.resetTransform();
    }
    if (settings.glow && settings.power) {
      ctx.globalAlpha = settings.power / 100;
      draw(settings.glowColor, radius);
      ctx.globalAlpha = 1;
    }
    if (!effectsOnly && !settings.grain) draw(settings.color, settings.soft);
    if (settings.grain || effectsOnly) {
      const body = surface(temp.width,temp.height);
      const bodyContext = body.getContext('2d', { willReadFrequently: true });
      bodyContext.setTransform(sx,0,0,sy,pad-region.x+ox,pad-region.y+oy);
      bodyContext.fillStyle = settings.color;
      if (!effectsOnly && settings.soft) bodyContext.filter = 'blur(' + settings.soft * Math.sqrt(sx*sy) + 'px)';
      for (const {path,rule} of paths) bodyContext.fill(path,rule);
      if (effectsOnly && settings.glow) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(body,0,0);
        ctx.globalCompositeOperation = 'source-over';
      }
      const shape = bodyContext.getImageData(pad,pad,region.w,region.h);
      for (let y = 0, i = 0; y < region.h; y++) {
        const py = Math.floor((y + region.y - oy) / sy);
        for (let x = 0; x < region.w; x++, i += 4) {
          if (!shape.data[i+3]) continue;
          const delta = (noise(Math.floor((x+region.x-ox)/sx),py,8)-.5)*settings.grain/78;
          const tint = delta > 0 ? pale : dark, strength = Math.abs(delta);
          for (let ch = 0; ch < 3; ch++) {
            shape.data[i+ch] = effectsOnly ? tint[ch] : mix(shape.data[i+ch],tint[ch],strength);
          }
          if (effectsOnly) shape.data[i+3] *= strength;
        }
      }
      bodyContext.putImageData(shape,pad,pad);
      ctx.drawImage(body,pad,pad,region.w,region.h,pad,pad,region.w,region.h);
      body.width = 1;
    }
    context.drawImage(temp,pad,pad,region.w,region.h,0,0,region.w,region.h);
    temp.width = 1;
  }
  return { render };
}
