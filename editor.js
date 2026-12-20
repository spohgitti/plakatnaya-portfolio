const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const icons = {
  picture: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m3 17 5-4 4 3 4-6 5 5"/>',
  type: '<path d="M4 6V4h16v2M12 4v16m-3 0h6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/>',
  export: '<path d="M11 5H4v15h16v-7M14 4h6v6m0-6-9 9"/>',
  sparkles: '<path d="M10 2c0 5-3 8-8 8 5 0 8 3 8 8 0-5 3-8 8-8-5 0-8-3-8-8Zm8 12c0 2-1 4-4 4 3 0 4 2 4 4 0-2 1-4 4-4-3 0-4-2-4-4Z"/>',
  scissors: '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="m8.5 8.5 12 11m-12-4 12-11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>',
  undo: '<path d="M3 9h11c8 0 8 10 0 10M3 9l5-5M3 9l5 5"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  eyeoff: '<path d="M3 3l18 18M3 12s3-4 6-5m5-1c5 1 8 6 8 6s-1 2-4 4m-4 2c-5 1-9-2-11-6"/>',
  mesh: '<path d="M4 4h16v16H4zm5 0v16m6-16v16M4 9h16M4 15h16"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  stencil: '<path d="M4 4h16v16H4Z"/><path fill="currentColor" d="M4 4h16L4 20Z"/>',
  dots: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="1"/><circle cx="6" cy="18" r="1"/><circle cx="18" cy="18" r="3"/>',
  grain: '<path d="M5 7h3m5 0h1m4 0h1M7 12h1m4 0h4m-11 5h1m4 0h1m5 0h3"/>'
};
const icon = (name, className = '') => '<svg class="icon ' + className + '" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
function putIcon(element, name) {
  element.querySelector(':scope > .icon')?.remove();
  element.insertAdjacentHTML('afterbegin', icon(name));
}
for (const element of $$('[data-icon]')) putIcon(element, element.dataset.icon);

import { clamp, contain, cover, imagePixels, photoSampler } from './photo.js';
import { gridPoints, readLettering, textGeometry, textPainter, warpFunction } from './lettering.js';
import { loadImage, loadPhoto, paintMask, selectObject } from './selection.js';
import { downloadBlob, letteringSVG, photoSVG, rasterFile, svgFile } from './export.js';

const preset = ['#231619', '#f15936', '#ffe4aa'];
const demoPhotoUrl = 'assets/demo-idk.jpg';
const defaultPhotoCrop = () => ({ scale: 100, x: .5, y: .5 });
const photoDefaults = () => ({
  mode: 'palette', palette: [...preset], contrast: 12,
  stencil: { on: false, simplify: 42, sharpness: 78, spray: 40 },
  halftone: { on: false, shape: 'circle', size: 90, step: 9, count: 3, colors: ['#221518', '#f15936', '#ffe4aa', '#fff2dc', '#ffffff'] },
  aging: { on: true, grain: 19, scuff: 12, paper: 24 }
});
const textDefaults = () => ({
  x: 50, y: 79, scale: 87, angle: -6, grid: gridPoints(4), cells: 4,
  color: '#fff1d6', grain: 12, soft: 0, glow: false, radius: 17, power: 65, glowColor: '#ee783b'
});
const state = {
  tab: 'photo', view: 'composition', width: 736, height: 736,
  customCanvasSize: false,
  photo: null, text: null, photoSettings: photoDefaults(), textSettings: textDefaults(),
  visibility: { photo: true, text: true }, mask: null, brush: '', brushSize: 5,
  pendingSelection: false, selecting: false, grid: false, gridIndex: 0, zoom: 1,
  format: 'png', exportLayer: 'photo', matte: '#ffffff', quality: 92, exporting: false
};
const artboard = $('#artboard'), stage = $('#stage'), interaction = $('#interaction-canvas');
const preview = { photo: $('#photo-canvas'), text: $('#text-canvas'), overlay: interaction };
const canvasFields = { width: $('#canvas-width'), height: $('#canvas-height') };
let toastTimer, photoJob = 0, textJob = 0, raf = 0, currentDrag, brushCursor, geometry, previewScale = 1;
const changed = { photo: true, text: true, overlay: true };
const papers = { A4: [210,297], A3: [297,420], A2: [420,594], A1: [594,841] };

function notify(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4400);
}
function setPressed(buttons, key, value) {
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset[key] === value));
}
function formatSize(w,h) { return w + ' × ' + h + ' px'; }
function requestRender(...layers) {
  for (const layer of layers.length ? layers : ['photo','text','overlay']) changed[layer] = true;
  if (!raf) raf = requestAnimationFrame(renderPreview);
}
function sizePreview() {
  const scale = Math.min(Math.max(1, stage.clientWidth - 54) / state.width,
    Math.max(1, stage.clientHeight - 96) / state.height) * state.zoom;
  const w = Math.max(1, Math.round(state.width * scale));
  const h = Math.max(1, Math.round(state.height * scale));
  artboard.style.width = w + 'px';
  artboard.style.height = h + 'px';
  $('#zoom-label').textContent = state.zoom === 1 ? 'По размеру' : Math.round(state.zoom * 100) + ' %';
  // Keep UI responsive while retaining a sharp image on high-density displays.
  const density = Math.min(devicePixelRatio || 1, 2, 980 / Math.max(w,h));
  const baseWidth = Math.max(1, Math.round(w * density));
  const baseHeight = Math.max(1, Math.round(h * density));
  for (const canvas of Object.values(preview)) if (canvas.width !== baseWidth || canvas.height !== baseHeight) {
    canvas.width = baseWidth; canvas.height = baseHeight;
    requestRender();
  }
}
new ResizeObserver(sizePreview).observe(stage);

function makeSpec(width, height) {
  return { width,height,documentWidth:state.width,documentHeight:state.height,image:state.photo?.image,region:{x:0,y:0,w:width,h:height} };
}

function photoFrame() {
  const { image,crop } = state.photo;
  const base = cover(state.width,state.height,image.naturalWidth,image.naturalHeight);
  const w = Math.max(state.width, base.w * crop.scale / 100);
  const h = Math.max(state.height, base.h * crop.scale / 100);
  return {
    x: clamp(state.width/2 - w*crop.x, state.width-w, 0),
    y: clamp(state.height/2 - h*crop.y, state.height-h, 0),
    w,h
  };
}
function canMovePhoto() {
  return state.tab === 'photo' && state.photo && !state.selecting && !state.pendingSelection &&
    (state.view === 'original' || state.visibility.photo && !state.brush);
}
function updatePhotoCropUI() {
  const crop = state.photo?.crop;
  $('#photo-scale').disabled = !crop;
  $('#photo-scale').value = crop?.scale ?? 100;
  $('#photo-scale-value').value = (crop?.scale ?? 100) + '%';
  $('#reset-photo-crop').disabled = !crop || crop.scale === 100 && crop.x === .5 && crop.y === .5;
}
function movePhotoBy(dx,dy) {
  const frame = photoFrame();
  const x = clamp(frame.x+dx,state.width-frame.w,0);
  const y = clamp(frame.y+dy,state.height-frame.h,0);
  if (x === frame.x && y === frame.y) return;
  state.photo.crop.x = (state.width/2-x)/frame.w;
  state.photo.crop.y = (state.height/2-y)/frame.h;
  updatePhotoCropUI();
  requestRender('photo');
}
function updateCanvasUI() {
  $('#canvas-size').textContent = $('#canvas-foot-size').textContent = formatSize(state.width,state.height);
  $('#match-photo-size').disabled = !state.photo || !state.customCanvasSize;
  sizePreview();
  updateExportUI();
  requestRender();
}
function matchCanvasToPhoto() {
  const { naturalWidth, naturalHeight } = state.photo.image;
  const scale = Math.min(1, Number(canvasFields.width.max) / naturalWidth, Number(canvasFields.height.max) / naturalHeight);
  state.width = Math.max(1, Math.round(naturalWidth * scale));
  state.height = Math.max(1, Math.round(naturalHeight * scale));
  canvasFields.width.value = state.width;
  canvasFields.height.value = state.height;
  state.customCanvasSize = false;
}
function renderPreview() {
  raf = 0;
  const { width,height } = preview.photo;
  const spec = makeSpec(width,height);
  const original = state.view === 'original' || state.pendingSelection;
  previewScale = width / state.width;
  if (changed.photo) {
    const context = preview.photo.getContext('2d');
    context.clearRect(0,0,width,height);
    if (state.photo && (state.visibility.photo || original)) {
      const sampler = photoSampler(state.photo.pixels,state.mask,state.photoSettings,photoFrame(),original);
      sampler.render(context,spec);
    }
  }
  if (changed.text) {
    const context = preview.text.getContext('2d');
    context.clearRect(0,0,width,height);
    geometry = state.text && textGeometry(state.text.lettering,state.textSettings,state.width,state.height);
    if (geometry && state.visibility.text && !original) textPainter(geometry,state.textSettings).render(context,spec);
  }
  if (changed.overlay || changed.text) drawOverlay();
  for (const layer of Object.keys(changed)) changed[layer] = false;
}
function drawOverlay() {
  const ctx = interaction.getContext('2d'), w = interaction.width, h = interaction.height;
  ctx.clearRect(0,0,w,h);
  const density = w / artboard.clientWidth || 1;
  if (state.tab === 'text' && state.grid && state.visibility.text && geometry && state.view === 'composition') {
    const { cells } = state.textSettings;
    const place = (u,v) => {
      const [x,y] = geometry.position(u,v);
      return [x*w/state.width,y*h/state.height];
    };
    ctx.lineWidth = density * 1.2;
    ctx.strokeStyle = '#ddd8ff';
    for (let i = 0; i <= cells; i++) for (let axis = 0; axis <= 1; axis++) {
      ctx.beginPath();
      for (let j = 0; j <= cells * 4; j++) {
        const p = axis ? place(i/cells,j/(cells*4)) : place(j/(cells*4),i/cells);
        if (j) ctx.lineTo(...p); else ctx.moveTo(...p);
      }
      ctx.stroke();
    }
    gridPoints(cells).forEach(([u,v],i) => {
      const [x,y] = place(u,v), isCorner = (u === 0 || u === 1) && (v === 0 || v === 1);
      ctx.beginPath();
      ctx.arc(x,y,(isCorner ? 5 : 3.4)*density,0,2*Math.PI);
      ctx.fillStyle = i === state.gridIndex ? '#c9ff7a' : '#fff';
      ctx.fill(); ctx.strokeStyle = '#4937ef'; ctx.stroke();
    });
  }
  if (brushCursor && state.brush && state.view === 'composition' && state.tab === 'photo') {
    ctx.beginPath();
    ctx.arc(brushCursor.x * previewScale,brushCursor.y * h/state.height,widthOfBrush() * previewScale,0,Math.PI*2);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3*density; ctx.stroke();
    ctx.strokeStyle = '#4937ef'; ctx.lineWidth = 1.4*density; ctx.stroke();
  }
}
function widthOfBrush() { return Math.min(state.width,state.height) * state.brushSize / 200; }

function updateLayerUI() {
  for (const kind of ['photo','text']) {
    const isActive = state.tab === kind;
    $('#' + kind + '-panel').hidden = !isActive;
    $('#' + kind + '-tab').setAttribute('aria-selected', String(isActive));
    $('#' + kind + '-tab').tabIndex = isActive ? 0 : -1;
    $('[data-layer-row="' + kind + '"]').classList.toggle('active',isActive);
    const toggle = $('[data-visibility="' + kind + '"]'), visible = state.visibility[kind];
    const label = (visible ? 'Скрыть ' : 'Показать ') + (kind === 'photo' ? 'изображение' : 'текст');
    toggle.setAttribute('aria-pressed',String(visible)); toggle.setAttribute('aria-label',label); toggle.title = label;
    putIcon(toggle,visible ? 'eye' : 'eyeoff');
  }
  setPressed($$('[data-view]'),'view',state.view);
  const status = $('#canvas-status');
  status.lastChild.textContent = state.view === 'original' ? 'Исходное изображение' : state.pendingSelection ? 'Выберите объект на холсте' : 'Композиция слоёв';
  updateCursor();
}
function updateCursor() {
  const moving = !!canMovePhoto();
  const brushing = state.tab === 'photo' && (state.pendingSelection || state.brush && state.view === 'composition');
  const moveButton = $('#move-photo');
  moveButton.setAttribute('aria-pressed',String(moving));
  moveButton.disabled = !state.photo || state.selecting;
  if (currentDrag?.type === 'photo') interaction.style.cursor = 'grabbing';
  else if (moving || state.tab === 'text' && state.view === 'composition') interaction.style.cursor = 'grab';
  else interaction.style.cursor = brushing ? 'crosshair' : 'default';
}
function switchTab(kind) {
  const wasSelecting = state.pendingSelection;
  state.tab = kind;
  if (kind !== 'photo') state.pendingSelection = false;
  state.exportLayer = kind;
  $('#export-layer').value = kind;
  updateLayerUI();
  updateMaskUI();
  updateExportUI();
  requestRender(...(wasSelecting ? ['photo','text','overlay'] : ['overlay']));
}
function updateMaskUI(message) {
  $('#mask-tools').hidden = !state.mask;
  $('#mask-hint').hidden = !state.mask && !state.pendingSelection && !state.selecting;
  const hint = message || (state.selecting ? 'Выделяем объект…' : state.pendingSelection ? 'Нажмите внутри объекта на холсте.' : 'Поправьте край кистью на холсте.');
  $('#mask-hint').textContent = hint;
  $('#segment').disabled = state.selecting;
  $('#segment').lastChild.textContent = state.pendingSelection ? 'Отменить выделение' : state.mask ? 'Выделить заново' : 'Вырезать объект';
  setPressed($$('[data-brush]'),'brush',state.brush);
  updateCursor();
}
function updateGridUI() {
  $('#grid-toggle').setAttribute('aria-pressed',String(state.grid));
  $('#grid-toggle').lastChild.textContent = state.grid ? 'Скрыть сетку' : 'Показать сетку';
  $('#reset-grid').disabled = !state.text;
}

function setPhoto(payload, name) {
  if (state.photo?.url.startsWith('blob:')) URL.revokeObjectURL(state.photo.url);
  if (currentDrag?.type === 'photo') currentDrag = null;
  const { image,url } = payload;
  const sourceScale = Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight));
  state.photo = { image,url,name,crop:defaultPhotoCrop(),
    pixels:imagePixels(image,Math.max(1,Math.round(image.naturalWidth*sourceScale)),Math.max(1,Math.round(image.naturalHeight*sourceScale))) };
  state.mask = null;
  state.brush = '';
  state.pendingSelection = false;
  state.selecting = false;
  state.visibility.photo = true;
  if (!state.customCanvasSize) matchCanvasToPhoto();
  state.view = 'composition';
  state.zoom = 1;
  for (const id of ['#photo-thumb','#photo-layer-thumb']) {
    const thumb = $(id);
    thumb.classList.add('has-image');
    thumb.style.backgroundImage = 'url("' + url + '")';
  }
  $('#photo-name').textContent = name;
  const sourceSize = formatSize(image.naturalWidth,image.naturalHeight);
  $('#photo-meta').textContent = sourceSize;
  $('#photo-layer-meta').textContent = sourceSize;
  artboard.classList.remove('boot');
  updatePhotoCropUI();
  updateMaskUI();
  updateLayerUI();
  updateCanvasUI();
}
function setText(svg, name, demo) {
  const lettering = readLettering(svg);
  state.text = { lettering,name };
  state.textSettings = textDefaults();
  if (!demo) Object.assign(state.textSettings,{ x:50,y:50,scale:66,angle:0,grain:0 });
  state.visibility.text = true;
  state.grid = false;
  state.gridIndex = 0;
  $('#text-name').textContent = name;
  $('#text-meta').textContent = 'Векторные контуры';
  $('#text-layer-meta').textContent = name;
  makeTextControls();
  updateGridUI();
  updateLayerUI();
  requestRender('text','overlay');
}

async function loadDemo() {
  const photoTicket = ++photoJob, textTicket = ++textJob;
  const [image, svg] = await Promise.all([loadImage(demoPhotoUrl), fetch('assets/noise-type.svg').then((r) => r.text())]);
  if (photoTicket !== photoJob || textTicket !== textJob) return;
  state.photoSettings = { ...photoDefaults(), mode:'original', contrast:0 };
  state.format = 'png';
  setPhoto({image,url:demoPhotoUrl},'мем idk.jpg');
  setText(svg,'Шум.svg',true);
  state.visibility.text = false;
  makePhotoControls();
  switchTab('photo');
}

async function openFile(kind,file) {
  if (!file) return;
  try {
    if (kind === 'photo') {
      const id = ++photoJob;
      const payload = await loadPhoto(file);
      if (id !== photoJob) { URL.revokeObjectURL(payload.url); return; }
      setPhoto(payload,file.name);
    } else {
      const id = ++textJob;
      if (file.size > 8 * 1024 ** 2) throw new Error('Размер SVG превышает 8 МБ.');
      const source = await file.text();
      if (id !== textJob) return;
      setText(source,file.name,false);
      state.view = 'composition';
    }
    switchTab(kind);
    requestRender();
  } catch (error) { notify(error.message || 'Не удалось открыть файл.'); }
}
for (const kind of ['photo','text']) {
  const input = $('#' + kind + '-file'), card = $('[data-drop="' + kind + '"]');
  input.addEventListener('change',() => { openFile(kind,input.files[0]); input.value = ''; });
  card.addEventListener('dragover',(event) => { event.preventDefault(); card.classList.add('dragging'); });
  card.addEventListener('dragleave',() => card.classList.remove('dragging'));
  card.addEventListener('drop',(event) => {
    event.preventDefault(); card.classList.remove('dragging'); openFile(kind,event.dataTransfer.files[0]);
  });
}

function range(parent,label,value,min,max,changed,unit = '') {
  const element = document.createElement('label');
  element.className = 'slider';
  const title = document.createElement('span'), readout = document.createElement('output'), input = document.createElement('input');
  title.textContent = label;
  input.type = 'range'; input.min = min; input.max = max; input.value = value;
  input.setAttribute('aria-label',label);
  const update = () => { readout.value = input.value + unit; };
  input.addEventListener('input',() => { update(); changed(Number(input.value)); });
  element.append(title,readout,input); parent.append(element); update();
  return (newValue) => { input.value = Math.round(newValue); update(); };
}
function swatches(parent, items) {
  const row = document.createElement('div'); row.className = 'palette';
  for (const [label,value,changed] of items) {
    const field = document.createElement('label');
    field.className = 'color'; field.textContent = label;
    const input = document.createElement('input');
    input.type = 'color'; input.value = value; input.setAttribute('aria-label',label);
    input.addEventListener('input',() => changed(input.value));
    field.append(input); row.append(field);
  }
  parent.append(row);
}
function options(parent,label,values,current,changed) {
  const element = document.createElement('label'); element.className = 'export-field';
  const title = document.createElement('span'); title.className = 'field-label'; title.textContent = label;
  const select = document.createElement('select');
  for (const [name,value] of values) {
    const option = document.createElement('option'); option.value = value; option.textContent = name; select.append(option);
  }
  select.value = current;
  select.addEventListener('change',() => changed(select.value));
  element.append(title,select); parent.append(element);
}
function pills(parent,choices,current,changed,label) {
  const row = document.createElement('div'); row.className = 'segmented';
  row.setAttribute('role','group'); row.setAttribute('aria-label',label);
  for (const [name,key] of choices) {
    const button = document.createElement('button');
    button.textContent = name; button.type = 'button'; button.dataset.option = key;
    button.addEventListener('click',() => { setPressed([...row.children],'option',key); changed(key); });
    row.append(button);
  }
  setPressed([...row.children],'option',current); parent.append(row);
}
function toggleButton(label,value,changed) {
  const input = document.createElement('input');
  input.type = 'checkbox'; input.checked = value; input.className = 'toggle'; input.setAttribute('aria-label',label);
  input.addEventListener('click',(event) => event.stopPropagation());
  input.addEventListener('change',() => changed(input.checked));
  return input;
}
function makePhotoControls() {
  const color = $('#color-controls');
  const effects = $('#effects');
  const settings = state.photoSettings;
  color.replaceChildren(); effects.replaceChildren();
  function update() { requestRender('photo'); updateExportUI(); }
  pills(color,[['Исходный','original'],['Ч/Б','gray'],['Палитра','palette']],settings.mode,(value) => {
    settings.mode = value; paletteUI.hidden = value !== 'palette'; update();
  },'Цвет изображения');
  const paletteUI = document.createElement('div'); color.append(paletteUI); paletteUI.hidden = settings.mode !== 'palette';
  function paletteFields() {
    paletteUI.replaceChildren();
    swatches(paletteUI,['Тени','Средние','Светлые'].map((title,i) => [title,settings.palette[i],(value) => {
      settings.palette[i] = value; update();
    }]));
    const warm = document.createElement('button'); warm.className = 'button quiet reset'; warm.textContent = 'Тёплый пресет';
    warm.addEventListener('click',() => { settings.palette = [...preset]; paletteFields(); update(); });
    paletteUI.append(warm);
  }
  paletteFields();
  range(color,'Контраст',settings.contrast,-70,70,(value) => { settings.contrast = value; update(); });
  function effect(key,label,mark,render,initialOpen = false) {
    const item = document.createElement('details'); item.className = 'effect'; item.open = initialOpen;
    const summary = document.createElement('summary');
    summary.innerHTML = icon(mark) + '<span>' + label + '</span>';
    const toggle = toggleButton(label,settings[key].on,(value) => {
      settings[key].on = value; if (value) item.open = true; update();
    });
    summary.append(toggle); summary.insertAdjacentHTML('beforeend',icon('chevron','chevron')); item.append(summary);
    const body = document.createElement('div'); body.className = 'effect-body';
    render(body,settings[key]); item.append(body); effects.append(item);
  }
  function tuning(body,record,descriptors) {
    for (const [key,label,min,max,unit] of descriptors) {
      range(body,label,record[key],min,max,(value) => { record[key] = value; update(); },unit);
    }
  }
  effect('stencil','Трафарет','stencil',(body,record) => {
    tuning(body,record,[['simplify','Упрощение',0,100,'%'],['sharpness','Чёткость границ',0,100,'%'],['spray','Напыление',0,100,'%']]);
  });
  effect('halftone','Халфтон','dots',(body,record) => {
    options(body,'Форма',[['Круги','circle'],['Квадраты','square'],['Линии','line']],record.shape,(value) => { record.shape = value; update(); });
    tuning(body,record,[['size','Размер',15,100,'%'],['step','Шаг сетки',5,45,' px']]);
    options(body,'Количество цветов',[2,3,4,5].map((n) => [n,n]),record.count,(value) => {
      record.count = Number(value); showInks(); update();
    });
    const inkFields = document.createElement('div'); body.append(inkFields);
    function showInks() {
      inkFields.replaceChildren();
      swatches(inkFields,record.colors.slice(0,record.count).map((color,i) => [String(i+1),color,(value) => { record.colors[i] = value; update(); }]));
    }
    showInks();
  });
  effect('aging','Состаривание','grain',(body,record) => {
    tuning(body,record,[['grain','Зерно',0,100,'%'],['scuff','Потёртости',0,100,'%'],['paper','Бумажная фактура',0,100,'%']]);
  },true);

  const brush = $('#brush-control'); brush.replaceChildren();
  range(brush,'Диаметр кисти',state.brushSize,1,28,(value) => { state.brushSize = value; requestRender('overlay'); },'%');
}
let transformDisplays = {};
function makeTextControls() {
  const controls = state.textSettings;
  const transform = $('#transform-controls'), grid = $('#grid-controls'), style = $('#text-controls');
  transform.replaceChildren(); grid.replaceChildren(); style.replaceChildren();
  function update() { requestRender('text','overlay'); updateExportUI(); }
  for (const [key,label,min,max,unit] of [['x','По горизонтали',-50,150,'%'],['y','По вертикали',-50,150,'%'],['scale','Масштаб',5,175,'%'],['angle','Поворот',-180,180,'°']]) {
    transformDisplays[key] = range(transform,label,controls[key],min,max,(value) => { controls[key] = value; update(); },unit);
  }
  options(grid,'Плотность сетки',[4,5,6,8,10].map((n) => [n + ' × ' + n,n]),controls.cells,(value) => {
    const oldWarp = warpFunction(controls.grid,controls.cells), newCells = Number(value);
    const newRest = gridPoints(newCells);
    const cornersOnly = gridPoints(newCells);
    const previousCorners = [oldWarp(0,0),oldWarp(1,0),oldWarp(0,1),oldWarp(1,1)];
    [0,newCells,cornersOnly.length-newCells-1,cornersOnly.length-1].forEach((i,j) => { cornersOnly[i] = previousCorners[j]; });
    const baseWarp = warpFunction(cornersOnly,newCells);
    controls.cells = newCells;
    controls.grid = newRest.map(([u,v],i) => {
      if ((u === 0 || u === 1) && (v === 0 || v === 1)) return cornersOnly[i];
      const [x,y] = oldWarp(u,v), [bx,by] = baseWarp(u,v);
      return [u+x-bx,v+y-by];
    });
    state.gridIndex = 0; update();
  });
  swatches(style,[['Заливка',controls.color,(value) => { controls.color = value; update(); }]]);
  for (const [key,label,max,unit] of [['grain','Зерно',100,'%'],['soft','Мягкость краёв',30,' px']]) {
    range(style,label,controls[key],0,max,(value) => { controls[key] = value; update(); },unit);
  }
  const glow = document.createElement('label'); glow.className = 'glow-toggle control-label'; glow.textContent = 'Свечение';
  const glowArea = document.createElement('div'); glowArea.hidden = !controls.glow;
  glow.append(toggleButton('Свечение',controls.glow,(value) => {
    controls.glow = value; glowArea.hidden = !value; update();
  }));
  style.append(glow,glowArea);
  swatches(glowArea,[['Цвет свечения',controls.glowColor,(value) => { controls.glowColor = value; update(); }]]);
  for (const [key,label,max,unit] of [['power','Сила',100,'%'],['radius','Радиус',65,' px']]) {
    range(glowArea,label,controls[key],0,max,(value) => { controls[key] = value; update(); },unit);
  }
}

function photoPosition(point) {
  const frame = photoFrame();
  return { u: (point.x-frame.x)/frame.w, v:(point.y-frame.y)/frame.h, frame };
}
function canvasPoint(event) {
  const rect = interaction.getBoundingClientRect();
  return { x:(event.clientX-rect.left)*state.width/rect.width, y:(event.clientY-rect.top)*state.height/rect.height };
}
async function pickObject(point) {
  const { u,v } = photoPosition(point);
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return;
  const photo = state.photo;
  state.selecting = true;
  state.pendingSelection = false;
  state.visibility.photo = true;
  updateMaskUI(); updateLayerUI();
  try {
    const {mask,fallback} = await selectObject(photo,u,v);
    if (state.photo !== photo) return;
    state.mask = mask;
    state.brush = 'add';
    state.selecting = false;
    updateMaskUI(fallback ? 'Использовано выделение по краям. Поправьте маску кистью.' : 'Объект выделен. Поправьте край кистью на холсте.');
  } catch (error) {
    if (state.photo !== photo) return;
    state.selecting = false;
    updateMaskUI();
    notify(error.message || 'Не удалось выделить объект.');
  }
  updateLayerUI();
  requestRender();
}
function applyBrush(point, previous = point) {
  const { frame } = photoPosition(point), r = widthOfBrush(), distance = Math.hypot(point.x-previous.x,point.y-previous.y);
  const count = Math.max(1,Math.ceil(distance/(r*.48)));
  for (let i = 1; i <= count; i++) {
    const x = previous.x + (point.x-previous.x)*i/count, y = previous.y + (point.y-previous.y)*i/count;
    paintMask(state.mask,(x-frame.x)/frame.w,(y-frame.y)/frame.h,r/frame.w,r/frame.h,state.brush === 'add');
  }
  requestRender('photo','overlay');
}
function hitGrid(point) {
  if (!state.grid || !geometry) return -1;
  const nodes = gridPoints(state.textSettings.cells);
  let hit = -1, min = 14 * state.width / artboard.clientWidth;
  nodes.forEach(([u,v],i) => {
    const [x,y] = geometry.position(u,v), distance = Math.hypot(point.x-x,point.y-y);
    if (distance < min) { min = distance; hit = i; }
  });
  return hit;
}
interaction.addEventListener('pointerdown',(event) => {
  if (event.button !== 0 || !event.isPrimary) return;
  const point = canvasPoint(event), settings = state.textSettings;
  if (state.tab === 'photo' && state.pendingSelection && state.photo) { pickObject(point); return; }
  if (canMovePhoto()) {
    currentDrag = { type:'photo',point };
  } else if (state.view !== 'composition') return;
  else if (state.tab === 'photo' && state.brush && state.mask) {
    currentDrag = { type:'brush',point };
    applyBrush(point);
  } else if (state.tab === 'text' && geometry && state.visibility.text) {
    const i = hitGrid(point), b = geometry.bounds;
    if (i >= 0) {
      state.gridIndex = i;
      currentDrag = { type:'grid',point,i,from:[...settings.grid[i]],unrotate:geometry.unrotate };
    } else if (point.x >= b.x && point.x <= b.x+b.w && point.y >= b.y && point.y <= b.y+b.h) {
      currentDrag = { type:'move',point,x:settings.x,y:settings.y };
    }
  }
  if (currentDrag) {
    currentDrag.pointerId = event.pointerId;
    interaction.setPointerCapture(event.pointerId);
    if (currentDrag.type === 'photo') updateCursor();
  }
});
interaction.addEventListener('pointermove',(event) => {
  if (!event.isPrimary) return;
  const point = canvasPoint(event), settings = state.textSettings;
  brushCursor = point;
  if (!currentDrag) { requestRender('overlay'); return; }
  const d = currentDrag;
  if (d.type === 'brush') { applyBrush(point,d.point); d.point = point; return; }
  const dx = point.x-d.point.x, dy = point.y-d.point.y;
  if (d.type === 'photo') {
    if (canMovePhoto()) movePhotoBy(dx,dy);
    d.point = point;
    return;
  }
  if (d.type === 'move') {
    settings.x = clamp(d.x+dx/state.width*100,-50,150);
    settings.y = clamp(d.y+dy/state.height*100,-50,150);
    transformDisplays.x(settings.x); transformDisplays.y(settings.y);
  } else {
    const [x,y] = d.unrotate(dx,dy);
    settings.grid[d.i] = [clamp(d.from[0]+x,-.65,1.65),clamp(d.from[1]+y,-.65,1.65)];
  }
  requestRender('text','overlay');
});
for (const name of ['pointerup','pointercancel','lostpointercapture']) interaction.addEventListener(name,(event) => {
  if (currentDrag?.pointerId !== event.pointerId) return;
  currentDrag = null;
  updateCursor();
});
interaction.addEventListener('pointerleave',() => { brushCursor = null; requestRender('overlay'); });
interaction.addEventListener('keydown',(event) => {
  if (event.key === 'Escape' && state.pendingSelection) {
    state.pendingSelection = false; updateMaskUI(); updateLayerUI(); requestRender(); return;
  }
  const shifts = { ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1] };
  if (!shifts[event.key]) return;
  const [x,y] = shifts[event.key], speed = event.shiftKey ? 4 : 1;
  if (canMovePhoto()) {
    event.preventDefault();
    movePhotoBy(x*Math.max(1,state.width*.01)*speed,y*Math.max(1,state.height*.01)*speed);
    return;
  }
  if (state.tab !== 'text' || !geometry) return;
  event.preventDefault();
  const settings = state.textSettings;
  if (state.grid) {
    if (event.altKey) {
      state.gridIndex = clamp(state.gridIndex + x + y*(settings.cells+1),0,settings.grid.length-1);
    } else {
      const node = settings.grid[state.gridIndex];
      node[0] = clamp(node[0]+x*.008*speed,-.65,1.65); node[1] = clamp(node[1]+y*.008*speed,-.65,1.65);
    }
  } else {
    settings.x = clamp(settings.x+x*speed,-50,150); settings.y = clamp(settings.y+y*speed,-50,150);
    transformDisplays.x(settings.x); transformDisplays.y(settings.y);
  }
  requestRender('text','overlay');
});

for (const button of $$('[data-tab]')) button.addEventListener('click',() => switchTab(button.dataset.tab));
$('.section-tabs').addEventListener('keydown',(event) => {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault();
  const kind = event.key === 'Home' ? 'photo' : event.key === 'End' ? 'text' : state.tab === 'photo' ? 'text' : 'photo';
  switchTab(kind); $('#' + kind + '-tab').focus();
});
for (const button of $$('[data-visibility]')) button.addEventListener('click',() => {
  const kind = button.dataset.visibility; state.visibility[kind] = !state.visibility[kind];
  updateLayerUI(); requestRender(kind,'overlay');
});
for (const button of $$('[data-view]')) button.addEventListener('click',() => {
  state.pendingSelection = false; state.view = button.dataset.view;
  updateMaskUI(); updateLayerUI(); requestRender();
});
$('#move-photo').addEventListener('click',() => {
  state.brush = '';
  state.pendingSelection = false;
  state.visibility.photo = true;
  updateMaskUI();
  updateLayerUI();
  interaction.focus({preventScroll:true});
  requestRender();
});
$('#photo-scale').addEventListener('input',(event) => {
  const { u,v } = photoPosition({ x:state.width/2, y:state.height/2 });
  Object.assign(state.photo.crop,{ scale:event.target.valueAsNumber, x:u, y:v });
  updatePhotoCropUI();
  updatePhotoPrintResolution();
  requestRender('photo');
});
$('#reset-photo-crop').addEventListener('click',() => {
  state.photo.crop = defaultPhotoCrop();
  updatePhotoCropUI();
  updatePhotoPrintResolution();
  requestRender('photo');
});
for (const button of $$('[data-brush]')) button.addEventListener('click',() => {
  state.brush = state.brush === button.dataset.brush ? '' : button.dataset.brush;
  state.view = 'composition'; state.visibility.photo = true;
  updateMaskUI(); updateLayerUI(); requestRender();
});
$('#segment').addEventListener('click',() => {
  if (!state.photo) { $('#photo-file').click(); return; }
  state.pendingSelection = !state.pendingSelection;
  state.view = 'composition'; state.brush = '';
  if (state.pendingSelection) interaction.focus();
  updateMaskUI(); updateLayerUI(); requestRender();
});
$('#reset-mask').addEventListener('click',() => {
  state.pendingSelection = false; state.mask = null; state.brush = '';
  updateMaskUI(); updateLayerUI(); requestRender('photo','overlay');
});
$('#grid-toggle').addEventListener('click',() => {
  if (!state.text) { $('#text-file').click(); return; }
  state.grid = !state.grid;
  state.view = 'composition'; state.visibility.text = true;
  updateGridUI(); updateLayerUI(); requestRender();
});
$('#reset-grid').addEventListener('click',() => {
  state.textSettings.grid = gridPoints(state.textSettings.cells); state.gridIndex = 0;
  requestRender('text','overlay');
});
function zoom(value) { state.zoom = clamp(value,.5,3); sizePreview(); }
$('#zoom-in').addEventListener('click',() => zoom(state.zoom+.25));
$('#zoom-out').addEventListener('click',() => zoom(state.zoom-.25));
for (const id of ['#zoom-fit','#zoom-label']) $(id).addEventListener('click',() => zoom(1));
$('#demo-button').addEventListener('click',() => loadDemo().catch((error) => notify(error.message)));

function exportSize() {
  if ($('#size-mode').value === 'print') {
    const mm = [...papers[$('#paper-size').value]];
    if ($('#orientation').value === 'landscape') mm.reverse();
    const ppi = clamp(Math.round(Number($('#ppi').value) || 300),36,600);
    return { width:Math.round(mm[0]/25.4*ppi),height:Math.round(mm[1]/25.4*ppi),ppi,mm };
  }
  return { width:state.width, height:state.height };
}
function updateExportUI() {
  const jpg = state.format === 'jpg', svg = state.format === 'svg', text = state.exportLayer === 'text';
  const hasLayer = text ? state.text : state.photo;
  const canVector = text || state.photoSettings.stencil.on || state.photoSettings.halftone.on;
  const hasEffects = text ? state.textSettings.grain > 0 || state.textSettings.glow && state.textSettings.power > 0
    : state.photoSettings.aging.on || state.photoSettings.stencil.on && state.photoSettings.stencil.spray > 0;
  const printing = $('#size-mode').value === 'print';
  setPressed($$('[data-format]'),'format',state.format);
  $('#jpg-controls').hidden = !jpg;
  $('#print-controls').hidden = !printing;
  $('#download-effects').hidden = !svg || !canVector || !hasEffects || !hasLayer;
  $('#download').disabled = state.exporting || !hasLayer || svg && !canVector;
  $('#download-effects').disabled = state.exporting;
  $('#download').lastChild.textContent = 'Скачать ' + state.format.toUpperCase();
  const {width,height,ppi,mm} = exportSize();
  let hint = jpg ? 'С подложкой' : svg ? 'Векторные контуры' : 'С прозрачностью';
  if (svg && !canVector) hint = 'Для SVG включите трафарет или халфтон.';
  else if (printing) hint = formatSize(width,height) + ' · ' + ppi + ' ppi';
  else if ($('#crop-mode').value === 'canvas') hint += ' · ' + formatSize(width,height);
  else hint += ' · обрезка по слою';
  $('#export-hint').textContent = hint;
  updatePhotoPrintResolution(mm);
}
function updatePhotoPrintResolution(mm = exportSize().mm) {
  if (!mm || !state.photo) return;
  const fitted = contain(mm[0],mm[1],state.width,state.height), photo = photoFrame();
  const actual = Math.round(Math.min(state.photo.image.naturalWidth/(fitted.w*photo.w/state.width),state.photo.image.naturalHeight/(fitted.h*photo.h/state.height))*25.4);
  $('#photo-ppi').textContent = 'Фото на листе · ' + actual + ' ppi из исходника';
}

function photoBounds(sampler, documentWidth, documentHeight) {
  const { frame } = sampler;
  const sourceWidth = Math.max(state.mask?.width ?? 0, state.photo.pixels.width);
  const sourceHeight = Math.max(state.mask?.height ?? 0, state.photo.pixels.height);
  const width = Math.ceil(sourceWidth * documentWidth / frame.w);
  const height = Math.ceil(sourceHeight * documentHeight / frame.h);
  const stepX = documentWidth / width, stepY = documentHeight / height;
  let x1 = width, y1 = height, x2 = -1, y2 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = ((x+.5)*stepX-frame.x)/frame.w, v = ((y+.5)*stepY-frame.y)/frame.h;
    if (sampler.maskAlpha(u,v)*sampler.sourceAlpha(u,v) < .008) continue;
    x1 = Math.min(x1,x); y1 = Math.min(y1,y);
    x2 = Math.max(x2,x); y2 = Math.max(y2,y);
  }
  if (x2 < x1) throw new Error('Слой изображения полностью прозрачный.');
  const left = Math.max(0,x1-1), top = Math.max(0,y1-1);
  return { x:left*stepX, y:top*stepY,
    w:(Math.min(width,x2+2)-left)*stepX, h:(Math.min(height,y2+2)-top)*stepY };
}
function layerPlacement(spec,bounds) {
  if ($('#crop-mode').value !== 'trim') return { x:0,y:0,w:spec.width,h:spec.height };
  const sx = spec.sx ?? spec.width/spec.documentWidth, sy = spec.sy ?? spec.height/spec.documentHeight;
  const ox = spec.ox || 0, oy = spec.oy || 0;
  const x = clamp(Math.floor(bounds.x*sx+ox),0,spec.width), y = clamp(Math.floor(bounds.y*sy+oy),0,spec.height);
  const right = clamp(Math.ceil((bounds.x+bounds.w)*sx+ox),0,spec.width), bottom = clamp(Math.ceil((bounds.y+bounds.h)*sy+oy),0,spec.height);
  if (right <= x || bottom <= y) throw new Error('Слой находится за пределами холста.');
  return { x,y,w:right-x,h:bottom-y };
}
async function exportLayer(effectOnly = false) {
  if (state.exporting) return;
  const files = $('#export-message');
  state.exporting = true; files.textContent = 'Готовим файл…'; updateExportUI();
  try {
    const {width,height,ppi} = exportSize(), format = effectOnly ? 'png' : state.format, isText = state.exportLayer === 'text';
    if (format !== 'svg' && width * height > 102e6) throw new Error('Этот размер превышает 102 мегапикселя. Уменьшите ppi или выберите SVG.');
    const spec = makeSpec(width,height);
    const fitted = contain(width,height,state.width,state.height);
    Object.assign(spec,{sx:fitted.w/state.width,sy:fitted.h/state.height,ox:fitted.x,oy:fitted.y});
    const settings = structuredClone(isText ? state.textSettings : state.photoSettings);
    let renderer, vectors, bounds, name;
    const trim = $('#crop-mode').value === 'trim';
    if (isText) {
      if (!state.text) throw new Error('Сначала загрузите надпись SVG.');
      const geometry = textGeometry(state.text.lettering,settings,state.width,state.height);
      const pad = Math.ceil(3 * Math.max(settings.soft,settings.glow && settings.power ? settings.radius : 0));
      const b = geometry.bounds;
      bounds = { x:b.x-pad,y:b.y-pad,w:b.w+2*pad,h:b.h+2*pad };
      renderer = textPainter(geometry,settings);
      if (format === 'svg') vectors = letteringSVG(geometry,settings);
      name = 'текст';
    } else {
      if (!state.photo) throw new Error('Сначала загрузите изображение.');
      renderer = photoSampler(state.photo.pixels,structuredClone(state.mask),settings,photoFrame());
      if (trim) bounds = photoBounds(renderer,spec.documentWidth,spec.documentHeight);
      if (format === 'svg') vectors = photoSVG(renderer,settings,spec.documentWidth,spec.documentHeight);
      name = 'изображение';
    }
    const placement = layerPlacement(spec,bounds);
    const blob = format === 'svg' ? svgFile(spec,vectors,placement) : await rasterFile(
      (context, band) => renderer.render(context,band,effectOnly ? 'effects' : 'full'),
      spec,placement,format,{ppi,matte:state.matte,quality:state.quality},
      (amount) => { files.textContent = 'Готовим файл · ' + Math.round(amount*100) + '%'; }
    );
    downloadBlob(blob,name+(effectOnly?'-фактура':'')+'.'+format);
    files.textContent = 'Готово · ' + formatSize(placement.w,placement.h);
  } catch (error) {
    files.textContent = error.message || 'Экспорт завершился с ошибкой.';
  } finally { state.exporting = false; updateExportUI(); }
}

$('#export-layer').addEventListener('change',(event) => { state.exportLayer = event.target.value; updateExportUI(); });
for (const button of $$('[data-format]')) button.addEventListener('click',() => { state.format = button.dataset.format; updateExportUI(); });
for (const id of ['#crop-mode','#size-mode','#paper-size','#orientation','#ppi']) {
  $(id).addEventListener('input',updateExportUI);
}
for (const [axis, input] of Object.entries(canvasFields)) {
  function resize(value) {
    if (state[axis] === value) return;
    state[axis] = value;
    state.customCanvasSize = true;
    updateCanvasUI();
  }
  input.addEventListener('input', () => {
    if (input.value && input.validity.valid) resize(input.valueAsNumber);
  });
  input.addEventListener('change', () => {
    const value = Number.isFinite(input.valueAsNumber) ? Math.round(input.valueAsNumber) : state[axis];
    resize(clamp(value,Number(input.min),Number(input.max)));
    input.value = state[axis];
  });
}
$('#match-photo-size').addEventListener('click', () => {
  matchCanvasToPhoto();
  updateCanvasUI();
});
swatches($('#jpg-controls'),[['Цвет подложки',state.matte,(value) => { state.matte = value; }]]);
range($('#jpg-controls'),'Качество JPG',state.quality,10,100,(value) => { state.quality = value; },'%');
$('#download').addEventListener('click',() => exportLayer());
$('#download-effects').addEventListener('click',() => exportLayer(true));
const editorTabs = $$('[data-editor-tab]');
function showEditorPane(pane) {
  $('.workspace').dataset.editorPane = pane;
  setPressed(editorTabs,'editorTab',pane);
}
for (const button of editorTabs) {
  button.addEventListener('click',() => showEditorPane(button.dataset.editorTab));
}
$('#top-export').addEventListener('click',() => {
  showEditorPane('export');
  $('#export-section').scrollIntoView({ block:'nearest',behavior:'smooth' });
  $('#export-layer').focus({preventScroll:true});
});

makePhotoControls(); makeTextControls(); updateLayerUI(); updateMaskUI(); updateGridUI(); updateExportUI();
loadDemo().catch((error) => { artboard.classList.remove('boot'); notify('Не удалось открыть пример. ' + error.message); });
