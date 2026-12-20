import { clamp, mix, rgb, surface } from './photo.js';
import { textPaths } from './lettering.js';

const hex = (channels) => '#' + channels.map((channel) => Math.round(channel).toString(16).padStart(2,'0')).join('');
const num = (n) => Math.round(n * 1000) / 1000;
const ahead = () => new Promise((resolve) => setTimeout(resolve, 0));

function outlines(field, width, height, test, frame) {
  const row = width + 1;
  const edges = new Map();
  const filled = (x,y) => x >= 0 && y >= 0 && x < width && y < height && test(field[y*width+x]);
  function edge(a,b) {
    const ends = edges.get(a);
    if (ends) ends.push(b);
    else edges.set(a,[b]);
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!filled(x,y)) continue;
    const p = y * row + x;
    if (!filled(x,y-1)) edge(p,p+1);
    if (!filled(x+1,y)) edge(p+1,p+1+row);
    if (!filled(x,y+1)) edge(p+1+row,p+row);
    if (!filled(x-1,y)) edge(p+row,p);
  }
  function take(a) {
    const ends = edges.get(a);
    if (!ends) return undefined;
    const next = ends.pop();
    if (!ends.length) edges.delete(a);
    return next;
  }
  const coords = (p) => num(frame.x + p%row * frame.w/width) + ',' + num(frame.y + Math.floor(p/row) * frame.h/height);
  const tracks = [];
  while (edges.size) {
    const first = edges.keys().next().value;
    let before = first, point = take(first), direction = point - before;
    const parts = ['M' + coords(first)];
    while (point !== undefined && point !== first) {
      const next = take(point);
      if (next === undefined || next - point !== direction) parts.push('L' + coords(point));
      before = point; point = next; direction = point - before;
    }
    if (parts.length >= 3) tracks.push(parts.join('') + 'Z');
  }
  return tracks.join('');
}

export function photoSVG(sampler, settings, documentWidth, documentHeight) {
  const { frame, inkAt, inks, maskAlpha, sourceAlpha, sourceColor, toneAt, stencilTone, steps } = sampler;
  const { halftone, palette, mode } = settings;
  if (!halftone.on && !settings.stencil.on) throw new Error('Для SVG включите трафарет или халфтон.');
  const visible = { x:0, y:0, w:documentWidth, h:documentHeight };
  const scale = 420 / Math.max(documentWidth,documentHeight);
  const width = Math.max(2,Math.ceil(documentWidth*scale)), height = Math.max(2,Math.ceil(documentHeight*scale));
  const field = new Uint8Array(width*height);
  const totals = Array.from({length:steps+1},() => [0,0,0,0]);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const px = (x+.5)*documentWidth/width-frame.x, py = (y+.5)*documentHeight/height-frame.y;
    const u = px/frame.w, v = py/frame.h;
    if (maskAlpha(u,v) * sourceAlpha(u,v) >= .5) {
      const level = Math.round(stencilTone(toneAt(u,v),px,py,false) * steps);
      field[y*width+x] = 1 + level;
      if (mode === 'original' && !halftone.on) {
        const color = sourceColor(u,v);
        for (let i=0;i<3;i++) totals[level][i] += color[i];
        totals[level][3]++;
      }
    }
  }
  if (!halftone.on) {
    const colors = palette.map(rgb);
    return Array.from({length: steps+1}, (_, level) => {
      const g = level / steps;
      const color = mode === 'palette'
        ? hex(g < .5 ? colors[0].map((c,i) => mix(c,colors[1][i],g*2)) : colors[1].map((c,i) => mix(c,colors[2][i],g*2-1)))
        : mode === 'original' && totals[level][3]
          ? hex(totals[level].slice(0,3).map((sum) => sum/totals[level][3]))
          : hex([g*255,g*255,g*255]);
      return '<path fill="' + color + '" fill-rule="evenodd" d="' + outlines(field,width,height,(v) => v === level+1,visible) + '"/>';
    }).join('');
  }
  const clip = outlines(field,width,height,(v) => v > 0,visible);
  const size = halftone.step;
  const firstColumn = Math.floor(-frame.x/size), columns = Math.ceil((documentWidth-frame.x)/size);
  const firstRow = Math.floor(-frame.y/size), rows = Math.ceil((documentHeight-frame.y)/size);
  const groups = Array.from({length:inks.length}, () => []);
  for (let row = firstRow; row < rows; row++) for (let col = firstColumn; col < columns; col++) {
    const cell = inkAt(col,row), x = frame.x + col*size, y = frame.y + row*size;
    const r = Math.min(size/2,cell.radius);
    const rect = (x,y,w,h) => `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"/>`;
    groups[cell.index+1].push(rect(x,y,size,size));
    const cx = frame.x + cell.x, cy = frame.y + cell.y;
    let shape;
    if (halftone.shape === 'line') shape = rect(x,cy-r,size,r*2);
    else if (halftone.shape === 'square') shape = rect(cx-r,cy-r,r*2,r*2);
    else if (cell.radius <= size/2) shape = `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(cell.radius)}"/>`;
    else {
      const baseline = size/2, extra = Math.sqrt(cell.radius ** 2 - baseline ** 2);
      const a = num(cx-baseline), b = num(cx+baseline), c = num(cy-baseline), d = num(cy+baseline);
      const l = num(cx-extra), h = num(cx+extra), t = num(cy-extra), f = num(cy+extra), radius = num(cell.radius);
      shape = `<path d="M${l},${c}H${h}A${radius},${radius} 0 0 1 ${b},${t}V${f}A${radius},${radius} 0 0 1 ${h},${d}H${l}A${radius},${radius} 0 0 1 ${a},${f}V${t}A${radius},${radius} 0 0 1 ${l},${c}Z"/>`;
    }
    groups[cell.index].push(shape);
  }
  // The base of each cell is lighter than its dot, so lay the inks down from light to dark.
  const layers = groups.map((shapes,i) => '<g fill="' + hex(inks[i]) + '">' + shapes.join('') + '</g>').reverse().join('');
  return '<defs><clipPath id="photo-clip"><path clip-rule="evenodd" d="' + clip + '"/></clipPath></defs><g clip-path="url(#photo-clip)">' + layers + '</g>';
}

export function svgFile(spec, contents, placement) {
  const sx = spec.sx ?? spec.width / spec.documentWidth, sy = spec.sy ?? spec.height / spec.documentHeight;
  const ox = spec.ox ?? 0, oy = spec.oy ?? 0;
  const { w,h,x,y } = placement;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g transform="matrix(${sx} 0 0 ${sy} ${ox-x} ${oy-y})">${contents}</g></svg>`;
  return new Blob([svg],{type:'image/svg+xml'});
}
export const letteringSVG = (geometry, settings) => textPaths(geometry.groups,settings.color);

const signature = Uint8Array.of(137,80,78,71,13,10,26,10);
const crcTable = Uint32Array.from({length:256}, (_, i) => {
  let crc = i;
  for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});
function chunk(type, data = new Uint8Array()) {
  const header = new Uint8Array(8), footer = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0,data.byteLength);
  header.set(new TextEncoder().encode(type),4);
  let crc = 0xffffffff;
  for (let i = 4; i < 8; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ header[i]) & 255];
  for (const b of data) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255];
  new DataView(footer.buffer).setUint32(0,(crc ^ 0xffffffff) >>> 0);
  return [header,data,footer];
}

export async function rasterFile(render, spec, placement, format, options, progress) {
  const { w,h,x,y } = placement;
  if (format === 'jpg') {
    const canvas = surface(w,h), context = canvas.getContext('2d');
    await ahead();
    if (!context) throw new Error('Браузеру не хватает памяти. Уменьшите размер JPG или выберите PNG.');
    for (let row = 0; row < h; row += 160) {
      const strip = surface(w,Math.min(160,h-row));
      render(strip.getContext('2d'),{...spec,region:{x,y:y+row,w,h:strip.height}});
      context.drawImage(strip,0,row);
      strip.width = 1;
      progress((row+1)/h);
      await ahead();
    }
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = options.matte;
    context.fillRect(0,0,w,h);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve,'image/jpeg',options.quality/100));
    canvas.width = 1;
    if (!blob) throw new Error('Браузеру не хватает памяти. Уменьшите размер JPG или выберите PNG.');
    if (!options.ppi) return blob;
    const start = new Uint8Array(await blob.slice(0,18).arrayBuffer());
    const dpi = Math.round(clamp(options.ppi,1,65535));
    if (String.fromCharCode(...start.slice(6,10)) === 'JFIF') {
      const view = new DataView(start.buffer);
      start[13] = 1; view.setUint16(14,dpi); view.setUint16(16,dpi);
      return new Blob([start,blob.slice(18)],{type:'image/jpeg'});
    }
    const jfif = Uint8Array.of(0xff,0xe0,0,16,74,70,73,70,0,1,1,1,dpi>>8,dpi&255,dpi>>8,dpi&255,0,0);
    return new Blob([start.slice(0,2),jfif,blob.slice(2)],{type:'image/jpeg'});
  }

  const ihdr = new Uint8Array(13), header = new DataView(ihdr.buffer);
  header.setUint32(0,w); header.setUint32(4,h);
  ihdr[8] = 8; ihdr[9] = 6;
  const parts = [signature,...chunk('IHDR',ihdr)];
  if (options.ppi) {
    const data = new Uint8Array(9), view = new DataView(data.buffer), ppm = Math.round(options.ppi/.0254);
    view.setUint32(0,ppm); view.setUint32(4,ppm); data[8] = 1;
    parts.push(...chunk('pHYs',data));
  }
  let row = 0;
  const bandHeight = Math.min(128,h);
  const strip = surface(w,bandHeight), ctx = strip.getContext('2d',{willReadFrequently:true});
  const stream = new ReadableStream({
    async pull(controller) {
      if (row >= h) { strip.width = 1; controller.close(); return; }
      await ahead();
      const height = Math.min(bandHeight,h-row);
      ctx.clearRect(0,0,w,bandHeight);
      render(ctx,{...spec,region:{x,y:y+row,w,h:height}});
      const { data } = ctx.getImageData(0,0,w,height);
      const bytes = new Uint8Array((w*4+1)*height);
      for (let r = 0, src = 0, dst = 0; r < height; r++) {
        bytes[dst++] = 1; // PNG Sub filter
        for (let i = 0; i < w*4; i++, src++) bytes[dst++] = data[src] - (i < 4 ? 0 : data[src-4]);
      }
      controller.enqueue(bytes);
      row += height;
      progress(row/h);
    }
  });
  const reader = stream.pipeThrough(new CompressionStream('deflate')).getReader();
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    parts.push(...chunk('IDAT',value));
  }
  parts.push(...chunk('IEND'));
  return new Blob(parts,{type:'image/png'});
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
