// Photo Edit Pilot — single-user pilot. Everything runs in the browser; the only
// network call is the image edit request to the Gemini API with the user's own key.

const $ = (id) => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem('pep.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pep.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

const API = 'https://generativelanguage.googleapis.com/v1beta';
// USD per output image, from Google's pricing page (checked 2026-11-28).
const PRICES = {
  'gemini-nano-banana-2.1': { '1K': 0.0336, '2K': 0.0504 },
  'gemini-3.1-flash-lite-image': { '1K': 0.0336 },
};
const RATIOS = [['1:1', 1], ['2:3', 2 / 3], ['3:2', 3 / 2], ['3:4', 3 / 4], ['4:3', 4 / 3], ['4:5', 4 / 5],
  ['5:4', 5 / 4], ['9:16', 9 / 16], ['16:9', 16 / 9], ['21:9', 21 / 9]];
const MAX_WORK = 2048; // working / export long edge
const MAX_MASK = 1024;

// Segmentation classes: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 accessories.
const AREAS = [
  { id: 'auto', label: 'Auto' },
  { id: 'hair', label: 'Hair', cls: [1], words: 'hair' },
  { id: 'face', label: 'Face', cls: [3], words: 'face' },
  { id: 'skin', label: 'Skin', cls: [2, 3], words: 'skin' },
  { id: 'clothes', label: 'Clothes', cls: [4], words: 'clothes' },
  { id: 'background', label: 'Background', cls: [0], words: 'background' },
  { id: 'person', label: 'Whole person', cls: [1, 2, 3, 4, 5], words: 'person' },
  { id: 'all', label: 'Everything' },
];
const KEYWORDS = [
  ['hair', /\b(hair\w*|bangs|fringe|ponytail|braids?|bald|curls?|curly)\b/i],
  ['face', /\b(face|beard|moustache|mustache|stubble|eyes?|eyebrows?|lips?|lipstick|make-?up|smile|teeth|nose|wrinkles?)\b/i],
  ['skin', /\b(skin|tan|tanned|arms?|hands?|tattoos?|complexion)\b/i],
  ['clothes', /\b(cloth\w*|shirt|t-?shirt|dress|outfit|jacket|coat|suit|hoodie|sweater|jeans|pants|trousers|skirt|saree|sari|kurta|blazer|uniform)\b/i],
  ['background', /\b(background|backdrop|sky|scenery|wall|behind)\b/i],
];

const S = {
  base: null, W: 0, H: 0, mW: 0, mH: 0,
  seg: null, segState: 'idle', segPromise: null,
  areaSel: new Set(['auto']), add: null, erase: null, brushUsed: false,
  mask: null, tint: null, coverage: 1, brush: null,
  variants: [], sel: -1, split: 0.5, history: [], busy: false, runId: 0,
};
window.__pep = S; // exposed for automated checks

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const fit = (w, h, max) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.round(w * k), Math.round(h * k)]; };

/* ---------- settings ---------- */
const cfg = {
  get key() { return LS.get('key', ''); },
  get demo() { return LS.get('demo', false); },
  get quality() { return LS.get('quality', '1K'); },
  get count() { return LS.get('count', 3); },
  get model() { const m = LS.get('model', 'gemini-nano-banana-2.1'); return m === 'custom' ? (LS.get('customModel', '') || 'gemini-nano-banana-2.1') : m; },
};
function price() { const p = PRICES[cfg.model]; return p ? (p[cfg.quality] ?? null) : null; }
function showSpend() { $('spend').textContent = '$' + LS.get('spend', 0).toFixed(2); }
function showCost() {
  const n = cfg.count, p = price();
  $('cost').textContent = cfg.demo ? 'Demo mode: no AI is called and nothing is charged.'
    : p === null ? `${n} preview${n > 1 ? 's' : ''} per command. Price for this model/quality is not in the app's table.`
    : `${n} preview${n > 1 ? 's' : ''} ≈ $${(n * p).toFixed(2)} per command (about $${p.toFixed(3)} each).`;
}
function openSettings() {
  $('key').value = cfg.key; $('demo').checked = cfg.demo; $('quality').value = cfg.quality; $('count').value = String(cfg.count);
  $('model').value = LS.get('model', 'gemini-nano-banana-2.1'); $('customModel').value = LS.get('customModel', '');
  $('customWrap').hidden = $('model').value !== 'custom';
  $('dlg').showModal();
}
$('btnSettings').onclick = openSettings;
$('model').onchange = () => { $('customWrap').hidden = $('model').value !== 'custom'; };
$('resetSpend').onclick = () => { LS.set('spend', 0); showSpend(); };
$('dlg').addEventListener('close', () => {
  LS.set('key', $('key').value.trim()); LS.set('demo', $('demo').checked); LS.set('quality', $('quality').value);
  LS.set('count', Number($('count').value)); LS.set('model', $('model').value); LS.set('customModel', $('customModel').value.trim());
  showCost();
});

function status(msg, err = false) { const el = $('status'); el.textContent = msg || ''; el.classList.toggle('err', !!err); }

/* ---------- photo loading ---------- */
$('file').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const [w, h] = fit(bmp.width, bmp.height, MAX_WORK);
    const c = mk(w, h); c.getContext('2d').drawImage(bmp, 0, 0, w, h); bmp.close?.();
    S.history = []; setBase(c);
    status(bmp.width > w ? `Photo loaded and resized to ${w}×${h} for editing.` : 'Photo loaded.');
  } catch (err) { status('Could not open that file as an image.', true); }
};
$('btnNew').onclick = () => $('file').click();

function setBase(c) {
  S.runId++; S.busy = false; $('btnGo').disabled = false;
  S.base = c; S.W = c.width; S.H = c.height; [S.mW, S.mH] = fit(S.W, S.H, MAX_MASK);
  S.add = mk(S.mW, S.mH); S.erase = mk(S.mW, S.mH); S.brushUsed = false;
  S.variants = []; S.sel = -1; S.seg = null; S.mask = null; S.tint = null;
  const st = $('stage'); const [dw, dh] = fit(S.W, S.H, 1440); st.width = dw; st.height = dh;
  st.style.maxHeight = '62vh'; st.hidden = false; $('empty').hidden = true; $('controls').hidden = false;
  $('btnUndo').disabled = S.history.length === 0;
  renderVariants(); rebuildMask(); segment();
}

/* ---------- on-device segmentation ---------- */
let segmenter = null;
async function getSegmenter() {
  if (segmenter) return segmenter;
  const { FilesetResolver, ImageSegmenter } = await import('./vendor/tasks-vision/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks('./vendor/tasks-vision/wasm');
  segmenter = await ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: './models/selfie_multiclass_256x256.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true,
  });
  return segmenter;
}
function segment() {
  const base = S.base; S.segState = 'loading'; updateAreaNote();
  S.segPromise = (async () => {
    try {
      const seg = await getSegmenter();
      const [w, h] = fit(base.width, base.height, 512);
      const small = mk(w, h); small.getContext('2d').drawImage(base, 0, 0, w, h);
      const res = seg.segment(small);
      const masks = res.confidenceMasks.map((m) => Float32Array.from(m.getAsFloat32Array()));
      const mw = res.confidenceMasks[0].width, mh = res.confidenceMasks[0].height;
      res.close?.();
      if (S.base !== base) return;
      S.seg = { w: mw, h: mh, masks }; S.segState = 'ready';
    } catch (err) {
      console.error(err);
      if (S.base !== base) return;
      S.segState = 'failed';
    }
    rebuildMask(); recomposite();
  })();
}

/* ---------- area (mask) ---------- */
function autoAreas() {
  const t = $('cmd').value;
  return KEYWORDS.filter(([, re]) => re.test(t)).map(([id]) => id);
}
function effectiveAreas() {
  if (S.areaSel.has('auto')) { const a = autoAreas(); return a.length ? a : ['all']; }
  return [...S.areaSel];
}
function blurred(src, px) {
  const c = mk(src.width, src.height); const x = c.getContext('2d');
  x.filter = `blur(${px}px)`; x.drawImage(src, 0, 0); return c;
}
function dilate(src, px) {
  if (px < 0.5) return src;
  const c = blurred(src, px); const x = c.getContext('2d', { willReadFrequently: true });
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 3; i < d.length; i += 4) {
    const a = d[i];
    d[i] = a <= 13 ? 0 : a >= 51 ? 255 : ((a - 13) * 255 / 38) | 0;
    d[i - 1] = d[i - 2] = d[i - 3] = 255;
  }
  x.putImageData(im, 0, 0); return c;
}
function classCanvas(clsSet) {
  const { w, h, masks } = S.seg; const im = new ImageData(w, h), d = im.data; let on = 0;
  for (let p = 0; p < w * h; p++) {
    let v = 0; for (const c of clsSet) { const m = masks[c][p]; if (m > v) v = m; }
    const a = v <= 0.3 ? 0 : v >= 0.7 ? 255 : ((v - 0.3) / 0.4 * 255) | 0;
    if (a > 127) on++;
    d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = 255; d[p * 4 + 3] = a;
  }
  const small = mk(w, h); small.getContext('2d').putImageData(im, 0, 0);
  const c = mk(S.mW, S.mH); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(small, 0, 0, S.mW, S.mH);
  return { canvas: c, coverage: on / (w * h) };
}
function rebuildMask() {
  if (!S.base) return;
  const ids = effectiveAreas();
  const cls = new Set();
  if (!ids.includes('all')) for (const id of ids) for (const c of (AREAS.find((a) => a.id === id)?.cls || [])) cls.add(c);
  const long = Math.max(S.mW, S.mH);
  let segC = null; S.coverage = 1;
  if (cls.size && S.seg) {
    const r = classCanvas(cls); S.coverage = r.coverage;
    segC = dilate(r.canvas, Number($('expand').value) / 100 * 0.08 * long);
  }
  if (!segC && !S.brushUsed) { S.mask = null; S.tint = null; }
  else {
    const m = mk(S.mW, S.mH); const x = m.getContext('2d');
    if (segC) x.drawImage(segC, 0, 0);
    x.drawImage(S.add, 0, 0);
    x.globalCompositeOperation = 'destination-out'; x.drawImage(S.erase, 0, 0);
    const f = Number($('feather').value) / 100 * 0.03 * long;
    S.mask = f >= 0.5 ? blurred(m, f) : m;
    const t = mk(S.mW, S.mH); const tx = t.getContext('2d');
    tx.drawImage(S.mask, 0, 0); tx.globalCompositeOperation = 'source-in';
    tx.fillStyle = '#ff2bd6'; tx.fillRect(0, 0, S.mW, S.mH); S.tint = t;
  }
  updateAreaNote(); draw();
}
function areaLabels(ids) { return ids.map((id) => AREAS.find((a) => a.id === id).label.toLowerCase()); }
function updateAreaNote() {
  const ids = effectiveAreas(), auto = S.areaSel.has('auto'); let t;
  const needsSeg = !ids.includes('all');
  if (needsSeg && S.segState === 'loading') t = 'Finding the person in the photo…';
  else if (needsSeg && S.segState === 'failed') t = 'Automatic area detection failed to load. Use the brush under “Fine-tune area” to mark what should change.';
  else if (needsSeg && S.coverage < 0.003) t = `No ${areaLabels(ids).join(' / ')} found in this photo. Brush the area under “Fine-tune area” instead.`;
  else if (needsSeg) t = `${auto ? 'Auto picked' : 'Selected'}: ${areaLabels(ids).join(' + ')}. Only the highlighted area will change.`;
  else if (S.brushUsed) t = 'Only the brushed area will change.';
  else t = auto ? 'No specific area recognised from the command yet — the AI may change anything. Pick an area or brush one to limit it.'
    : 'The AI may change anything in the photo.';
  $('areaNote').textContent = t;
  for (const b of $('chips').children) b.setAttribute('aria-pressed', String(S.areaSel.has(b.dataset.id)));
}
for (const a of AREAS) {
  const b = document.createElement('button'); b.className = 'chip'; b.type = 'button'; b.textContent = a.label; b.dataset.id = a.id;
  b.onclick = () => {
    if (a.id === 'auto' || a.id === 'all') S.areaSel = new Set([a.id]);
    else {
      S.areaSel.delete('auto'); S.areaSel.delete('all');
      S.areaSel.has(a.id) ? S.areaSel.delete(a.id) : S.areaSel.add(a.id);
      if (!S.areaSel.size) S.areaSel.add('auto');
    }
    rebuildMask(); recomposite();
  };
  $('chips').appendChild(b);
}
let cmdTimer = 0;
$('cmd').oninput = () => { clearTimeout(cmdTimer); cmdTimer = setTimeout(() => { if (S.areaSel.has('auto')) { rebuildMask(); } }, 250); };
for (const id of ['expand', 'feather']) $(id).oninput = () => { rebuildMask(); recompositeSoon(); };
$('showMask').onchange = draw;
$('restrict').onchange = recomposite;

/* ---------- brush ---------- */
function setBrush(mode) {
  S.brush = S.brush === mode ? null : mode;
  $('brushAdd').setAttribute('aria-pressed', String(S.brush === 'add'));
  $('brushErase').setAttribute('aria-pressed', String(S.brush === 'erase'));
  draw();
}
$('brushAdd').onclick = () => setBrush('add');
$('brushErase').onclick = () => setBrush('erase');
$('brushClear').onclick = () => {
  S.add = mk(S.mW, S.mH); S.erase = mk(S.mW, S.mH); S.brushUsed = false; rebuildMask(); recomposite();
};
function strokeTo(canvas, a, b, w, op) {
  const x = canvas.getContext('2d'); x.globalCompositeOperation = op; x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  x.lineWidth = w; x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
}
const stage = $('stage'); let drag = null, maskRaf = 0;
function pos(e) { const r = stage.getBoundingClientRect(); return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height }; }
stage.addEventListener('pointerdown', (e) => {
  if (!S.base) return;
  stage.setPointerCapture(e.pointerId); const p = pos(e);
  if (S.brush) { drag = { type: 'brush', last: { x: p.fx * S.mW, y: p.fy * S.mH } }; paint(p); }
  else if (S.sel >= 0) { drag = { type: 'split' }; S.split = Math.min(1, Math.max(0, p.fx)); draw(); }
});
stage.addEventListener('pointermove', (e) => {
  if (!drag) return; const p = pos(e);
  if (drag.type === 'brush') paint(p); else { S.split = Math.min(1, Math.max(0, p.fx)); draw(); }
});
const endDrag = () => { if (drag?.type === 'brush') { rebuildMask(); recomposite(); } drag = null; };
stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
function paint(p) {
  const cur = { x: p.fx * S.mW, y: p.fy * S.mH };
  const w = Number($('brushSize').value) / 100 * Math.max(S.mW, S.mH);
  if (S.brush === 'add') { strokeTo(S.add, drag.last, cur, w, 'source-over'); strokeTo(S.erase, drag.last, cur, w, 'destination-out'); }
  else { strokeTo(S.erase, drag.last, cur, w, 'source-over'); strokeTo(S.add, drag.last, cur, w, 'destination-out'); }
  S.brushUsed = true; drag.last = cur;
  if (!maskRaf) maskRaf = requestAnimationFrame(() => { maskRaf = 0; rebuildMask(); });
}

/* ---------- drawing ---------- */
function draw() {
  if (!S.base) return;
  const c = stage, x = c.getContext('2d'), w = c.width, h = c.height;
  const v = S.sel >= 0 ? S.variants[S.sel] : null;
  x.globalAlpha = 1; x.drawImage(v?.out || S.base, 0, 0, w, h);
  let hint = '';
  if (v?.out) {
    const sx = Math.round(S.split * w);
    if (sx > 0) { x.save(); x.beginPath(); x.rect(0, 0, sx, h); x.clip(); x.drawImage(S.base, 0, 0, w, h); x.restore(); }
    x.fillStyle = '#fff'; x.fillRect(sx - 1.5, 0, 3, h);
    x.beginPath(); x.arc(sx, h / 2, 16, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#111'; x.font = 'bold 16px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('⇆', sx, h / 2);
    hint = S.brush ? 'Brush is on: drag to paint the area' : 'Drag the line: original on the left, edit on the right';
  } else if (S.brush) hint = 'Brush is on: drag to paint the area';
  if (S.tint && $('showMask').checked && (!v?.out || S.brush)) { x.globalAlpha = 0.42; x.drawImage(S.tint, 0, 0, w, h); x.globalAlpha = 1; }
  $('stageHint').textContent = hint; $('stageHint').hidden = !hint;
}

/* ---------- compositing ---------- */
function composite(edit) {
  const out = mk(S.W, S.H), x = out.getContext('2d'); x.drawImage(S.base, 0, 0);
  if (!S.mask || !$('restrict').checked) { x.drawImage(edit, 0, 0); return out; }
  const t = mk(S.W, S.H), tx = t.getContext('2d'); tx.drawImage(edit, 0, 0);
  tx.globalCompositeOperation = 'destination-in'; tx.imageSmoothingQuality = 'high'; tx.drawImage(S.mask, 0, 0, S.W, S.H);
  x.drawImage(t, 0, 0); return out;
}
function recomposite() {
  for (const v of S.variants) if (v.edit) { v.out = composite(v.edit); thumb(v); }
  draw();
}
let rcTimer = 0;
function recompositeSoon() { clearTimeout(rcTimer); rcTimer = setTimeout(recomposite, 120); }

/* ---------- variants strip ---------- */
function thumb(v) {
  if (!v.el || !v.out) return;
  let c = v.el.querySelector('canvas');
  if (!c) { c = mk(160, 160); v.el.querySelector('.ph').replaceWith(c); }
  const s = Math.min(S.W, S.H); c.getContext('2d').drawImage(v.out, (S.W - s) / 2, (S.H - s) / 2, s, s, 0, 0, 160, 160);
}
function renderVariants() {
  const box = $('variants'); box.textContent = '';
  const has = S.variants.length > 0; box.hidden = !has; $('resultBar').hidden = !has;
  S.variants.forEach((v, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'variant' + (v.state === 'error' ? ' err' : '');
    b.setAttribute('aria-pressed', String(i === S.sel));
    const ph = document.createElement('div'); ph.className = 'ph';
    if (v.state === 'loading') { const sp = document.createElement('div'); sp.className = 'spin'; ph.appendChild(sp); }
    else if (v.state === 'error') ph.textContent = 'Failed';
    b.appendChild(ph);
    const s = document.createElement('span'); s.textContent = 'Option ' + (i + 1); b.appendChild(s);
    b.onclick = () => {
      if (v.state === 'error') { status(`Option ${i + 1}: ${v.error}`, true); return; }
      if (v.state !== 'ok') return;
      S.sel = i; renderVariants(); draw();
    };
    v.el = b; box.appendChild(b); thumb(v);
  });
  const ok = S.sel >= 0; $('btnKeep').disabled = !ok; $('btnSave').disabled = !ok;
}

/* ---------- request building ---------- */
function buildSend() {
  const long = cfg.quality === '2K' ? 2048 : 1024;
  const [w, h] = fit(S.W, S.H, long); const r = w / h;
  let best = RATIOS[0]; for (const x of RATIOS) if (Math.abs(Math.log(x[1] / r)) < Math.abs(Math.log(best[1] / r))) best = x;
  let pw = w, ph = h;
  if (r > best[1]) ph = Math.round(w / best[1]); else pw = Math.round(h * best[1]);
  const c = mk(pw, ph), x = c.getContext('2d'); const ox = Math.round((pw - w) / 2), oy = Math.round((ph - h) / 2);
  const padded = pw - w > 2 || ph - h > 2;
  if (padded) { x.filter = 'blur(24px)'; x.drawImage(S.base, -pw * 0.1, -ph * 0.1, pw * 1.2, ph * 1.2); x.filter = 'none'; }
  x.drawImage(S.base, ox, oy, w, h);
  return { canvas: c, aspect: best[0], rect: { x: ox / pw, y: oy / ph, w: w / pw, h: h / ph }, padded };
}
function buildPrompt(cmd, i, n, padded) {
  const ids = effectiveAreas();
  let area = '';
  if (S.mask) {
    const words = ids.includes('all') ? [] : ids.map((id) => AREAS.find((a) => a.id === id).words);
    area = words.length ? `Change only the ${words.join(' and ')}. ` : '';
  }
  return `Edit this photo according to this instruction: "${cmd}".\n${area}`
    + 'Keep everything else exactly as it is: the identity and face of anyone shown, pose, framing, background, lighting and colours. '
    + 'Do not crop, zoom, shift or reframe; the result must line up exactly with the input photo. Keep it photorealistic.'
    + (padded ? ' The blurred border is padding: leave it as it is.' : '')
    + (n > 1 ? ` This is option ${i + 1} of ${n}: give a distinct, plausible interpretation.` : '');
}
const toBlob = (c, type, q) => new Promise((res) => c.toBlob(res, type, q));
const toB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });

function findImage(node) { // last image block anywhere in the response, whichever API shape it has
  let found = null;
  (function walk(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const mime = n.mime_type || n.mimeType;
    if (typeof n.data === 'string' && n.data.length > 200 && (n.type === 'image' || (typeof mime === 'string' && mime.startsWith('image/')))) found = { data: n.data, mime: mime || 'image/png' };
    for (const k in n) walk(n[k]);
  })(node);
  return found;
}
function findText(node) {
  const out = [];
  (function walk(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (typeof n.text === 'string') out.push(n.text);
    for (const k of ['blockReason', 'finishReason', 'block_reason', 'finish_reason']) if (typeof n[k] === 'string' && n[k] !== 'STOP') out.push(n[k]);
    for (const k in n) walk(n[k]);
  })(node);
  return out.join(' ').slice(0, 240);
}
async function post(url, body, key) {
  let r;
  try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }); }
  catch { throw Object.assign(new Error('Network error: could not reach the AI service. Check the connection and try again.'), { status: 0 }); }
  let j = null; try { j = await r.json(); } catch { /* non-JSON body */ }
  if (!r.ok) {
    const e = (Array.isArray(j) ? j[0] : j)?.error;
    throw Object.assign(new Error(e?.message || `AI service returned HTTP ${r.status}`), { status: r.status });
  }
  return j;
}
async function callGemini({ prompt, b64, aspect }) {
  const key = cfg.key, model = cfg.model, size = cfg.quality;
  const fmt = { type: 'image', mime_type: 'image/jpeg', aspect_ratio: aspect };
  if (size !== '1K') fmt.image_size = size;
  let j;
  try {
    j = await post(`${API}/interactions`, {
      model, input: [{ type: 'text', text: prompt }, { type: 'image', mime_type: 'image/jpeg', data: b64 }], response_format: fmt,
    }, key);
  } catch (err) {
    // Older request shape as a fallback, only when the newer endpoint rejects the request itself.
    if (![400, 404].includes(err.status) || /api key/i.test(err.message)) throw err;
    const imageConfig = { aspectRatio: aspect }; if (size !== '1K') imageConfig.imageSize = size;
    try {
      j = await post(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
        contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: b64 } }] }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig },
      }, key);
    } catch { throw err; }
  }
  const img = findImage(j);
  if (!img) throw new Error('The AI returned no image' + (findText(j) ? `: ${findText(j)}` : ' (the request may have been blocked by its safety filter).'));
  const bin = atob(img.data); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: img.mime });
}
async function demoEdit(sent, i) {
  await new Promise((r) => setTimeout(r, 500 + 300 * i));
  const c = mk(sent.width, sent.height), x = c.getContext('2d');
  x.filter = `hue-rotate(${90 + 80 * i}deg) saturate(1.8)`; x.drawImage(sent, 0, 0);
  return toBlob(c, 'image/jpeg', 0.92);
}

/* ---------- generate ---------- */
$('btnGo').onclick = generate;
async function generate() {
  if (!S.base || S.busy) return;
  const cmd = $('cmd').value.trim();
  if (!cmd) { status('Type what should change first.', true); $('cmd').focus(); return; }
  if (!cfg.demo && !cfg.key) { status('Add your API key in Settings (or turn on Demo mode) to generate.', true); openSettings(); return; }
  S.busy = true; $('btnGo').disabled = true; const run = ++S.runId;
  try {
    if (S.segState === 'loading') { status('Finding the area to change…'); await S.segPromise; }
    if (run !== S.runId) return;
    clearTimeout(cmdTimer); rebuildMask();
    const n = cfg.count, demo = cfg.demo, p = price();
    const sent = buildSend();
    const b64 = demo ? null : await toB64(await toBlob(sent.canvas, 'image/jpeg', 0.92));
    S.variants = Array.from({ length: n }, () => ({ state: 'loading' })); S.sel = -1; S.split = 0.5; renderVariants(); draw();
    status(`Generating ${n} preview${n > 1 ? 's' : ''}… this usually takes 10–30 seconds.`);
    const vars = S.variants;
    await Promise.all(vars.map(async (v, i) => {
      try {
        const blob = demo ? await demoEdit(sent.canvas, i) : await callGemini({ prompt: buildPrompt(cmd, i, n, sent.padded), b64, aspect: sent.aspect });
        if (!demo && p !== null) { LS.set('spend', LS.get('spend', 0) + p); showSpend(); }
        const bmp = await createImageBitmap(blob);
        if (run !== S.runId) return;
        const e = mk(S.W, S.H), x = e.getContext('2d'); x.imageSmoothingQuality = 'high';
        const k = sent.rect;
        x.drawImage(bmp, k.x * bmp.width, k.y * bmp.height, k.w * bmp.width, k.h * bmp.height, 0, 0, S.W, S.H);
        bmp.close?.();
        v.edit = e; v.out = composite(e); v.state = 'ok';
        if (S.sel < 0) S.sel = i;
      } catch (err) { v.state = 'error'; v.error = err.message || String(err); }
      if (run === S.runId) { renderVariants(); draw(); }
    }));
    if (run !== S.runId) return;
    const ok = vars.filter((v) => v.state === 'ok').length, firstErr = vars.find((v) => v.state === 'error');
    if (!ok) status(`No previews were produced. ${firstErr?.error || ''}`, true);
    else status(ok < n ? `${ok} of ${n} previews ready. Tap a failed one to see why.` : 'Previews ready. Tap an option, then drag the line to compare with the original.', ok < n);
  } catch (err) { if (run === S.runId) status(err.message || String(err), true); }
  finally { if (run === S.runId) { S.busy = false; $('btnGo').disabled = false; } }
}

/* ---------- result actions ---------- */
$('btnDiscard').onclick = () => { S.variants = []; S.sel = -1; renderVariants(); draw(); status('Previews discarded. The photo is unchanged.'); };
$('btnKeep').onclick = () => {
  const v = S.variants[S.sel]; if (!v?.out) return;
  S.history.push(S.base); if (S.history.length > 8) S.history.shift();
  setBase(v.out); $('cmd').value = ''; rebuildMask();
  status('Edit kept. Type another change, or use ↶ to undo it.');
};
$('btnUndo').onclick = () => { const b = S.history.pop(); if (b) { setBase(b); status('Last kept edit undone.'); } };
$('btnSave').onclick = async () => {
  const v = S.variants[S.sel]; if (!v?.out) return;
  const blob = await toBlob(v.out, 'image/jpeg', 0.95);
  if (!blob) { status('Could not create the image file.', true); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `photo-edit-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.jpg`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  status(`Saved ${a.download} to your downloads.`);
};

showSpend(); showCost(); updateAreaNote();
