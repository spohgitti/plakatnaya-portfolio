import { clamp, smooth, imagePixels } from './photo.js';

const packageUrl = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const modelUrl = 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite';
let segmenterPromise, decoderPromise;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function loadImage(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}
function heicDecoder() {
  decoderPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
    script.onload = () => window.heic2any ? resolve(window.heic2any) : reject(new Error('Декодер HEIC недоступен.'));
    script.onerror = () => reject(new Error('Для загрузки декодера HEIC требуется подключение к интернету.'));
    document.head.append(script);
  }).catch((error) => { decoderPromise = null; throw error; });
  return decoderPromise;
}
export async function loadPhoto(file) {
  const name = file.name || '';
  const isHeic = /\.hei[cf]$/i.test(name) || /image\/hei[cf]/i.test(file.type);
  if (!isHeic && !/\.(png|jpe?g)$/i.test(name) && !/^image\/(png|jpeg)$/.test(file.type)) throw new Error('Выберите PNG, JPEG, JPG или HEIC.');
  let url = URL.createObjectURL(file);
  try {
    return { image: await loadImage(url), url };
  } catch {
    URL.revokeObjectURL(url);
    if (!isHeic) throw new Error('Не удалось прочитать изображение.');
    const convert = await heicDecoder();
    const decoded = await convert({ blob: file, toType: 'image/png', multiple: false });
    url = URL.createObjectURL(Array.isArray(decoded) ? decoded[0] : decoded);
    try {
      return { image: await loadImage(url), url };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error('Не удалось прочитать HEIC.');
    }
  }
}
async function startSegmenter() {
  const { FilesetResolver, InteractiveSegmenter } = await import(packageUrl + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(packageUrl + '/wasm');
  return InteractiveSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
    outputCategoryMask: false,
    outputConfidenceMasks: true
  });
}
async function smartMask(image, x, y) {
  segmenterPromise ??= startSegmenter().catch((error) => { segmenterPromise = null; throw error; });
  const segmenter = await Promise.race([segmenterPromise, wait(14000).then(() => { throw new Error('Время ожидания истекло.'); })]);
  let mask;
  segmenter.segment(image, { keypoint: { x, y } }, (result) => {
    const field = result.confidenceMasks.at(-1);
    const { width, height } = field;
    const data = Uint8ClampedArray.from(field.getAsFloat32Array(), (value) => 255 * smooth((value - .24) / .57));
    if (!data.some((value) => value > 160)) throw new Error('Объект не найден.');
    mask = { width, height, data };
  });
  return mask;
}

function localMask(image, u, v) {
  const scale = Math.min(1, 250 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(2, Math.round(image.naturalWidth * scale)), height = Math.max(2, Math.round(image.naturalHeight * scale));
  const { data: rgba } = imagePixels(image,width,height), count = width * height;
  const foreground = new Float32Array(count), background = new Float32Array(count);
  const startX = Math.round(u*(width-1)), startY = Math.round(v*(height-1));
  foreground.fill(1e9); background.fill(1e9);
  foreground[startY*width+startX] = 0;
  function link(field, i, j) {
    const a = i*4, b = j*4;
    const diff = Math.abs(rgba[a]-rgba[b]) + Math.abs(rgba[a+1]-rgba[b+1]) + Math.abs(rgba[a+2]-rgba[b+2]);
    const score = field[j] + .25 + diff * diff / 940;
    if (score < field[i]) field[i] = score;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y*width+x, d = Math.hypot(x-startX,y-startY);
    if ((x === 0 || y === 0 || x === width-1 || y === height-1) && d > 12) background[i] = 0;
    if (d < 4) foreground[i] = 0;
    if (rgba[i*4+3] < 5) background[i] = 0;
  }
  for (let pass = 0; pass < 5; pass++) {
    for (const field of [foreground,background]) {
      for (let i = 0; i < count; i++) {
        if (i % width) link(field,i,i-1);
        if (i >= width) link(field,i,i-width);
      }
      for (let i = count-1; i >= 0; i--) {
        if ((i+1) % width) link(field,i,i+1);
        if (i+width < count) link(field,i,i+width);
      }
    }
  }
  const data = Uint8ClampedArray.from(foreground, (value,i) => {
    const likelihood = (background[i] + 7) / (value * .63 + background[i] + 7);
    return 255 * smooth((likelihood-.41)/.17);
  });
  return { width, height, data };
}

export async function selectObject(photo, x, y) {
  try {
    const mask = await smartMask(photo.image, x, y);
    if (mask) return { mask, fallback: false };
  } catch (error) {
    console.info('MediaPipe недоступен, использовано выделение по краям.', error.message);
  }
  return { mask: localMask(photo.image, x,y), fallback: true };
}

export function paintMask(mask, x, y, radiusX, radiusY, add) {
  const cx = x * mask.width, cy = y * mask.height, rx = Math.max(radiusX * mask.width, 1), ry = Math.max(radiusY * mask.height, 1);
  const maxX = Math.min(mask.width-1, Math.ceil(cx+rx)), maxY = Math.min(mask.height-1, Math.ceil(cy+ry));
  for (let row = Math.max(0,Math.floor(cy-ry)); row <= maxY; row++) for (let col = Math.max(0,Math.floor(cx-rx)); col <= maxX; col++) {
    const distance = Math.hypot((col+.5-cx)/rx,(row+.5-cy)/ry);
    const weight = 255 * smooth((1-distance)/.35);
    const index = row*mask.width+col;
    mask.data[index] = add ? Math.max(mask.data[index],weight) : Math.min(mask.data[index],255-weight);
  }
}
