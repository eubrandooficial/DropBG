/* DropBG - remoção de fundo local no navegador.
   IA: @imgly/background-removal (ONNX/WASM roda no navegador, baixado de CDN na primeira vez).
   Cor única: algoritmo próprio em canvas, 100% offline. */
(() => {
'use strict';

const $ = (s) => document.querySelector(s);
const el = {
  intro: $('#intro'), work: $('#work'), dropzone: $('#dropzone'), fileInput: $('#fileInput'),
  stage: $('#stage'), frame: $('#frame'), origImg: $('#origImg'), resLayer: $('#resLayer'), resCv: $('#resCv'),
  procOver: $('#procOver'), procText: $('#procText'), procBar: $('#procBar'),
  fName: $('#fName'), fMeta: $('#fMeta'), hint: $('#hint'), strip: $('#strip'),
  btnRunOne: $('#btnRunOne'), btnRunAll: $('#btnRunAll'), btnAdd: $('#btnAdd'), btnClear: $('#btnClear'),
  btnDl: $('#btnDl'), btnZip: $('#btnZip'), btnPick: $('#btnPick'), btnKeyAll: $('#btnKeyAll'),
  segMode: $('#segMode'), optsAi: $('#optsAi'), optsKey: $('#optsKey'), selModel: $('#selModel'),
  keyColor: $('#keyColor'), rngTol: $('#rngTol'), rngSoft: $('#rngSoft'), outTol: $('#outTol'), outSoft: $('#outSoft'),
  chkContig: $('#chkContig'), swatches: $('#swatches'), bgCustom: $('#bgCustom'),
  selFmt: $('#selFmt'), selSize: $('#selSize'), rngQ: $('#rngQ'), outQ: $('#outQ'), qField: $('#qField'),
  chkTrim: $('#chkTrim'), fmtNote: $('#fmtNote'),
  toasts: $('#toasts'), consent: $('#consent'), btnAccept: $('#btnAccept'), btnTerms: $('#btnTerms'),
};

const S = {
  items: [], sel: null, mode: 'ai', bg: 'transparent', model: 'isnet_fp16',
  fmt: 'png', q: 92, size: 'orig', trim: false, tol: 28, soft: 18, contig: true,
  busy: false, cancel: false, picking: false, cmp: 0, prefix: '', batch: null,
};
let uid = 0;

/* ---------- utilidades ---------- */
const ic = (id) => `<svg class="ic"><use href="#i-${id}"/></svg>`;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const cur = () => S.items.find((i) => i.id === S.sel) || null;
const hex2rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgb2hex = (c) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const fmtBytes = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

function toast(msg, ms = 4500) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  el.toasts.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

function saveAs(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------- consentimento (só na primeira visita) ---------- */
const CKEY = 'dropbg_consent_v1';
const hasConsent = () => { try { return localStorage.getItem(CKEY) === '1'; } catch (e) { return false; } };
function openConsent(readOnly) {
  el.btnAccept.querySelector('span').textContent = readOnly ? 'Fechar' : 'Aceitar e continuar';
  el.consent.hidden = false;
  el.btnAccept.focus();
}
el.btnAccept.addEventListener('click', () => {
  try { localStorage.setItem(CKEY, '1'); } catch (e) { /* sem armazenamento */ }
  el.consent.hidden = true;
});
el.btnTerms.addEventListener('click', () => openConsent(true));
if (!hasConsent()) openConsent(false);

/* ---------- ZIP (sem compressão, sem dependências) ---------- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

async function makeZip(files) {
  const enc = new TextEncoder();
  const parts = []; const central = []; let offset = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const name = enc.encode(f.name);
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true);
    ch.setUint16(34, 0, true); ch.setUint16(36, 0, true); ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
    central.push(ch.buffer, name);
    offset += 30 + name.length + data.length;
  }
  let csize = 0;
  for (let i = 0; i < central.length; i++) csize += central[i].byteLength;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(4, 0, true); end.setUint16(6, 0, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, csize, true); end.setUint32(16, offset, true); end.setUint16(20, 0, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/* ---------- remoção por cor única ---------- */
function chroma(src, key, tol, soft, contig) {
  const w = src.width, h = src.height, n = w * h;
  const img = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
  const d = img.data;
  const tolV = tol * 1.6, softV = Math.max(1, soft * 1.6), limit = tolV + softV;
  const kr = key[0], kg = key[1], kb = key[2];
  const dist = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const dr = d[p] - kr, dg = d[p + 1] - kg, db = d[p + 2] - kb;
    dist[i] = Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
  }
  let reach = null;
  if (contig) {
    reach = new Uint8Array(n);
    const stack = new Int32Array(n); let sp = 0;
    const push = (i) => { if (!reach[i] && dist[i] < limit) { reach[i] = 1; stack[sp++] = i; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (sp > 0) {
      const i = stack[--sp]; const x = i % w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < n - w) push(i + w);
    }
  }
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (contig ? !reach[i] : dist[i] >= limit) continue;
    const dd = dist[i];
    let a = dd <= tolV ? 0 : (dd - tolV) / softV;
    if (a > 1) a = 1;
    if (a > 0 && a < 1) {
      const inv = 1 / a, ia = 1 - a;
      let v = (d[p] - kr * ia) * inv; d[p] = v < 0 ? 0 : v > 255 ? 255 : v;
      v = (d[p + 1] - kg * ia) * inv; d[p + 1] = v < 0 ? 0 : v > 255 ? 255 : v;
      v = (d[p + 2] - kb * ia) * inv; d[p + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
    d[p + 3] = Math.round(d[p + 3] * a);
  }
  const out = mk(w, h);
  out.getContext('2d').putImageData(img, 0, 0);
  return out;
}

function detectKey(bmp) {
  const sc = Math.min(1, 160 / Math.max(bmp.width, bmp.height));
  const w = Math.max(2, Math.round(bmp.width * sc)), h = Math.max(2, Math.round(bmp.height * sc));
  const c = mk(w, h);
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0, w, h);
  const d = cx.getImageData(0, 0, w, h).data;
  const bins = new Map();
  const t = Math.max(1, Math.min(2, Math.floor(Math.min(w, h) / 2)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!(y < t || y >= h - t || x < t || x >= w - t)) continue;
      const p = (y * w + x) * 4;
      if (d[p + 3] < 128) continue;
      const k = ((d[p] >> 4) << 8) | ((d[p + 1] >> 4) << 4) | (d[p + 2] >> 4);
      let b = bins.get(k);
      if (!b) { b = [0, 0, 0, 0]; bins.set(k, b); }
      b[0]++; b[1] += d[p]; b[2] += d[p + 1]; b[3] += d[p + 2];
    }
  }
  let best = null;
  bins.forEach((b) => { if (!best || b[0] > best[0]) best = b; });
  return best ? [best[1] / best[0], best[2] / best[0], best[3] / best[0]].map(Math.round) : [255, 255, 255];
}

/* ---------- IA (carregada sob demanda) ---------- */
const LIB_URLS = [
  'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm',
  'https://esm.sh/@imgly/background-removal@1.7.0',
  'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.8/+esm',
];
let libPromise = null;
function getLib() {
  if (!libPromise) {
    libPromise = (async () => {
      let last = null;
      for (const u of LIB_URLS) {
        try {
          const m = await import(u);
          const fn = m.removeBackground || m.default;
          if (typeof fn === 'function') return fn;
        } catch (e) { last = e; console.warn('Falha ao carregar', u, e); }
      }
      throw last || new Error('Biblioteca de IA indisponível');
    })();
    libPromise.catch(() => { libPromise = null; });
  }
  return libPromise;
}

function showProg(text, frac) {
  el.procOver.hidden = false;
  el.procText.textContent = text;
  el.procBar.style.width = (frac == null ? 100 : clamp(frac, 0, 1) * 100) + '%';
}
function hideProg() { el.procOver.hidden = true; }
function itemProg(text, frac) {
  const total = S.batch ? (S.batch.i + frac) / S.batch.n : frac;
  showProg(S.prefix + text, total);
}

async function runAI(it) {
  const fn = await getLib();
  it.status = 'proc'; refreshStrip();
  const P = {};
  try {
    itemProg('Preparando...', 0.02);
    const blob = await fn(it.file, {
      model: S.model,
      output: { format: 'image/png', quality: 1 },
      progress: (key, c, t) => {
        P[key] = [c, t];
        if (String(key).startsWith('fetch')) {
          let cc = 0, tt = 0;
          for (const k in P) if (k.startsWith('fetch')) { cc += P[k][0]; tt += P[k][1]; }
          const pct = tt ? cc / tt : 0;
          itemProg('Baixando o modelo ' + Math.round(pct * 100) + '%', pct * 0.5);
        } else {
          itemProg('Removendo o fundo...', 0.75);
        }
      },
    });
    it.ai = blob; it.aiModel = S.model; it.status = 'done';
  } catch (e) {
    it.status = 'err';
    throw e;
  } finally {
    refreshStrip();
  }
}

/* ---------- carregar arquivos ---------- */
async function addFiles(files) {
  const list = [...files].filter((f) => f.type && f.type.startsWith('image/'));
  if (!list.length) { toast('Nenhuma imagem válida encontrada.'); return; }
  let added = 0, failed = 0;
  for (const file of list) {
    try {
      const bmp = await createImageBitmap(file);
      const id = ++uid;
      const sc = Math.min(1, 168 / Math.max(bmp.width, bmp.height));
      const t = mk(Math.max(1, Math.round(bmp.width * sc)), Math.max(1, Math.round(bmp.height * sc)));
      t.getContext('2d').drawImage(bmp, 0, 0, t.width, t.height);
      const it = {
        id, file, name: file.name || ('imagem-' + id + '.png'), w: bmp.width, h: bmp.height,
        url: URL.createObjectURL(file), thumb: t.toDataURL('image/png'), key: detectKey(bmp),
        status: 'idle', ai: null, aiModel: '',
      };
      if (bmp.close) bmp.close();
      S.items.push(it);
      added++;
    } catch (e) { failed++; console.warn('Imagem ignorada', file.name, e); }
  }
  if (failed) toast(failed + ' arquivo(s) não puderam ser lidos.');
  if (!added) return;
  if (!cur() || S.items.length === added) S.sel = S.items[S.items.length - added].id;
  showWork();
}

function showWork() {
  el.intro.hidden = true; el.work.hidden = false;
  refreshStrip(); updateButtons(); syncKeyUI();
  requestAnimationFrame(render);
}

function removeItem(id) {
  const i = S.items.findIndex((x) => x.id === id);
  if (i < 0) return;
  if (S.busy && S.items[i].status === 'proc') return;
  URL.revokeObjectURL(S.items[i].url);
  S.items.splice(i, 1);
  srcCache = null; keyCache = null; aiCache = null;
  if (!S.items.length) {
    S.sel = null; el.work.hidden = true; el.intro.hidden = false; return;
  }
  if (S.sel === id) S.sel = S.items[Math.min(i, S.items.length - 1)].id;
  refreshStrip(); updateButtons(); syncKeyUI(); render();
}

function clearAll() {
  if (S.busy) return;
  if (S.items.length > 1 && !confirm('Remover todas as imagens da lista?')) return;
  S.items.forEach((i) => URL.revokeObjectURL(i.url));
  S.items = []; S.sel = null; srcCache = null; keyCache = null; aiCache = null;
  el.work.hidden = true; el.intro.hidden = false;
}

/* ---------- caches de imagem ---------- */
let srcCache = null, keyCache = null, aiCache = null;

function scaleTo(c, max) {
  const m = Math.max(c.width, c.height);
  if (m <= max) return c;
  const s = max / m;
  const o = mk(Math.max(1, Math.round(c.width * s)), Math.max(1, Math.round(c.height * s)));
  const x = o.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, o.width, o.height);
  return o;
}

async function decodeFull(blob) {
  const bmp = await createImageBitmap(blob);
  const c = mk(bmp.width, bmp.height);
  c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  return c;
}

async function loadSrc(it) {
  if (srcCache && srcCache.id === it.id) return srcCache;
  const canvas = await decodeFull(it.file);
  srcCache = { id: it.id, canvas, small: scaleTo(canvas, 1100) };
  return srcCache;
}

async function getAiPreview(it) {
  if (!it.ai) return null;
  if (aiCache && aiCache.blob === it.ai) return aiCache.canvas;
  const full = await decodeFull(it.ai);
  aiCache = { blob: it.ai, canvas: scaleTo(full, 1800) };
  return aiCache.canvas;
}

async function getKeyPreview(it) {
  const s = await loadSrc(it);
  const sig = [it.id, it.key.join(','), S.tol, S.soft, S.contig].join('|');
  if (keyCache && keyCache.sig === sig) return keyCache.canvas;
  const canvas = chroma(s.small, it.key, S.tol, S.soft, S.contig);
  keyCache = { sig, canvas };
  return canvas;
}

/* ---------- render ---------- */
let renderTok = 0, rafPending = false;
function scheduleRender() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => { rafPending = false; render(); });
}

function fitFrame(it) {
  const r = el.stage.getBoundingClientRect();
  const maxW = Math.max(60, r.width - 64), maxH = Math.max(60, r.height - 28);
  const sc = Math.min(maxW / it.w, maxH / it.h, 4);
  el.frame.style.width = Math.max(40, Math.round(it.w * sc)) + 'px';
  el.frame.style.height = Math.max(40, Math.round(it.h * sc)) + 'px';
}

function applyBg() {
  const res = el.resLayer;
  if (S.bg === 'transparent') { res.classList.add('checker'); res.style.background = ''; }
  else { res.classList.remove('checker'); res.style.background = S.bg; }
}
function applyCmp() { el.frame.style.setProperty('--p', S.cmp + '%'); }

function updateInfo(it) {
  el.fName.textContent = it.name;
  el.fMeta.textContent = it.w + ' x ' + it.h + ' px  -  ' + fmtBytes(it.file.size);
}

function updateHint(hasRes) {
  const it = cur();
  let t = 'Arraste a barra para comparar com o original.';
  if (S.picking) t = 'Clique na imagem para escolher a cor do fundo.';
  else if (S.mode === 'ai' && it && !hasRes) t = 'Clique em "Remover fundo" para processar esta imagem.';
  el.hint.textContent = t;
}

async function render() {
  const tok = ++renderTok;
  const it = cur();
  if (!it || el.work.hidden) return;
  updateInfo(it);
  fitFrame(it);
  if (el.origImg.dataset.id !== String(it.id)) { el.origImg.src = it.url; el.origImg.dataset.id = String(it.id); }
  let disp = null;
  try { disp = S.mode === 'ai' ? await getAiPreview(it) : await getKeyPreview(it); }
  catch (e) { console.error(e); }
  if (tok !== renderTok) return;
  if (disp) {
    if (el.resCv.width !== disp.width || el.resCv.height !== disp.height) { el.resCv.width = disp.width; el.resCv.height = disp.height; }
    const x = el.resCv.getContext('2d');
    x.clearRect(0, 0, disp.width, disp.height);
    x.drawImage(disp, 0, 0);
  }
  el.frame.classList.toggle('nores', !disp || S.picking);
  el.frame.classList.toggle('picking', S.picking);
  applyBg(); applyCmp(); updateHint(!!disp); updateButtons();
}

/* ---------- lista de miniaturas ---------- */
function refreshStrip() {
  el.strip.textContent = '';
  for (const it of S.items) {
    const d = document.createElement('div');
    d.className = 'thumb' + (it.id === S.sel ? ' on' : '') + (it.status === 'done' ? ' done' : '') + (it.status === 'proc' ? ' proc' : '') + (it.status === 'err' ? ' err' : '');
    d.dataset.id = it.id; d.tabIndex = 0; d.setAttribute('role', 'button'); d.title = it.name;
    d.style.backgroundImage = 'url(' + it.thumb + ')';
    d.innerHTML = '<span class="badge">' + ic(it.status === 'err' ? 'x' : 'check') + '</span><button type="button" class="rm" aria-label="Remover" data-rm="1">' + ic('x') + '</button>';
    el.strip.appendChild(d);
  }
}
el.strip.addEventListener('click', (e) => {
  const t = e.target.closest('.thumb'); if (!t) return;
  const id = +t.dataset.id;
  if (e.target.closest('[data-rm]')) { removeItem(id); return; }
  selectItem(id);
});
el.strip.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('thumb')) { e.preventDefault(); selectItem(+e.target.dataset.id); }
});

function selectItem(id) {
  if (S.sel === id) return;
  S.sel = id; S.picking = false;
  el.strip.querySelectorAll('.thumb').forEach((n) => n.classList.toggle('on', +n.dataset.id === id));
  syncKeyUI(); render();
}

function syncKeyUI() {
  const it = cur();
  if (it) el.keyColor.value = rgb2hex(it.key);
  el.btnPick.classList.toggle('on', S.picking);
}

function updateButtons() {
  const it = cur();
  el.btnRunOne.hidden = S.mode !== 'ai';
  el.btnRunOne.disabled = S.busy || !it;
  el.btnRunOne.querySelector('span').textContent = it && it.ai ? 'Refazer fundo' : 'Remover fundo';
  const stopMode = S.busy && !!S.batch;
  el.btnRunAll.disabled = (!S.items.length) || (S.busy && !stopMode);
  el.btnRunAll.innerHTML = stopMode ? ic('stop') + '<span>Parar</span>' : ic('spark') + '<span>Remover fundo de todas</span>';
  el.btnDl.disabled = S.busy || !it;
  el.btnZip.disabled = S.busy || !S.items.length;
  el.btnZip.hidden = S.items.length < 2;
  el.btnClear.disabled = S.busy;
  el.btnAdd.disabled = S.busy;
}

/* ---------- processamento ---------- */
async function withBusy(fn) {
  if (S.busy) return;
  S.busy = true; updateButtons(); showProg('Preparando...', 0);
  try { await fn(); }
  catch (e) {
    console.error(e);
    toast('Não foi possível concluir. Para a IA, confira sua conexão (o modelo é baixado na primeira vez). O modo Cor única funciona sem internet.', 7000);
  } finally {
    S.busy = false; S.prefix = ''; S.batch = null; hideProg();
    refreshStrip(); updateButtons(); render();
  }
}

function runOne() {
  const it = cur(); if (!it) return;
  withBusy(async () => { await runAI(it); S.cmp = 0; });
}

async function runAll() {
  if (S.busy) { S.cancel = true; return; }
  const todo = S.items.filter((i) => !i.ai || i.aiModel !== S.model);
  if (!todo.length) { toast('Todas as imagens já foram processadas.'); return; }
  S.cancel = false;
  await withBusy(async () => {
    await getLib();
    let ok = 0, bad = 0;
    for (let i = 0; i < todo.length; i++) {
      if (S.cancel) break;
      S.batch = { i, n: todo.length };
      S.prefix = todo.length > 1 ? 'Imagem ' + (i + 1) + ' de ' + todo.length + ' - ' : '';
      updateButtons();
      try { await runAI(todo[i]); ok++; } catch (e) { console.error(e); bad++; }
    }
    S.cmp = 0;
    toast(ok + ' imagem(ns) processada(s)' + (bad ? ', ' + bad + ' com erro.' : '.') + (S.cancel ? ' Interrompido.' : ''));
  });
}

/* ---------- exportação ---------- */
function trimCanvas(c) {
  const w = c.width, h = c.height;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (x1 < 0) return c;
  if (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1) return c;
  const o = mk(x1 - x0 + 1, y1 - y0 + 1);
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o;
}

async function getCutout(it) {
  if (S.mode === 'ai') {
    if (!it.ai) await runAI(it);
    return decodeFull(it.ai);
  }
  const src = await decodeFull(it.file);
  return chroma(src, it.key, S.tol, S.soft, S.contig);
}

async function exportBlob(it) {
  let c = await getCutout(it);
  if (S.trim) c = trimCanvas(c);
  if (S.size !== 'orig') {
    const m = +S.size, sc = Math.min(1, m / Math.max(c.width, c.height));
    if (sc < 1) {
      const o = mk(Math.max(1, Math.round(c.width * sc)), Math.max(1, Math.round(c.height * sc)));
      const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height);
      c = o;
    }
  }
  const out = mk(c.width, c.height);
  const x = out.getContext('2d');
  let bg = S.bg;
  if (S.fmt === 'jpg' && bg === 'transparent') bg = '#ffffff';
  if (bg !== 'transparent') { x.fillStyle = bg; x.fillRect(0, 0, out.width, out.height); }
  x.drawImage(c, 0, 0);
  const mime = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' }[S.fmt];
  const blob = await new Promise((r) => out.toBlob(r, mime, S.fmt === 'png' ? undefined : S.q / 100));
  if (!blob) throw new Error('Falha ao gerar o arquivo');
  return blob;
}

const extOf = (blob) => ({ 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[blob.type] || 'png');
const baseName = (n) => n.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '_') || 'imagem';

function downloadOne() {
  const it = cur(); if (!it) return;
  withBusy(async () => {
    showProg('Gerando arquivo...', null);
    const blob = await exportBlob(it);
    if (S.fmt === 'webp' && blob.type !== 'image/webp') toast('Seu navegador não exporta WebP. Salvei em PNG.');
    saveAs(blob, baseName(it.name) + '-dropbg.' + extOf(blob));
  });
}

function downloadZip() {
  if (!S.items.length) return;
  S.cancel = false;
  withBusy(async () => {
    if (S.mode === 'ai' && S.items.some((i) => !i.ai)) await getLib();
    const files = []; const used = new Set(); const n = S.items.length;
    for (let i = 0; i < n; i++) {
      const it = S.items[i];
      S.batch = { i, n }; S.prefix = 'Imagem ' + (i + 1) + ' de ' + n + ' - ';
      itemProg('Gerando...', 0.9);
      const blob = await exportBlob(it);
      let name = baseName(it.name) + '-dropbg.' + extOf(blob), k = 2;
      while (used.has(name.toLowerCase())) name = baseName(it.name) + '-dropbg-' + (k++) + '.' + extOf(blob);
      used.add(name.toLowerCase());
      files.push({ name, blob });
    }
    S.batch = null; S.prefix = '';
    showProg('Compactando o ZIP...', null);
    const zip = await makeZip(files);
    saveAs(zip, 'dropbg-' + files.length + '-imagens.zip');
    toast('ZIP pronto com ' + files.length + ' imagens.');
  });
}

/* ---------- interações do preview ---------- */
let dragging = false;
function moveCmp(e) {
  const r = el.frame.getBoundingClientRect();
  S.cmp = clamp((e.clientX - r.left) / r.width * 100, 0, 100);
  applyCmp();
}
async function pickAt(e) {
  const it = cur(); if (!it) return;
  const r = el.frame.getBoundingClientRect();
  const fx = clamp((e.clientX - r.left) / r.width, 0, 0.9999), fy = clamp((e.clientY - r.top) / r.height, 0, 0.9999);
  const s = await loadSrc(it);
  const px = s.canvas.getContext('2d', { willReadFrequently: true }).getImageData(Math.floor(fx * s.canvas.width), Math.floor(fy * s.canvas.height), 1, 1).data;
  it.key = [px[0], px[1], px[2]];
  S.picking = false; el.btnPick.classList.remove('on');
  syncKeyUI(); render();
}
el.frame.addEventListener('pointerdown', (e) => {
  if (!cur() || S.busy) return;
  if (S.picking) { pickAt(e); return; }
  if (el.frame.classList.contains('nores')) return;
  dragging = true;
  try { el.frame.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
  moveCmp(e);
});
el.frame.addEventListener('pointermove', (e) => { if (dragging) moveCmp(e); });
const endDrag = () => { dragging = false; };
el.frame.addEventListener('pointerup', endDrag);
el.frame.addEventListener('pointercancel', endDrag);

/* ---------- painel ---------- */
el.segMode.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]'); if (!b) return;
  S.mode = b.dataset.mode; S.picking = false;
  el.segMode.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  el.optsAi.hidden = S.mode !== 'ai'; el.optsKey.hidden = S.mode !== 'key';
  syncKeyUI(); updateButtons(); render();
});
el.selModel.addEventListener('change', () => { S.model = el.selModel.value; });
el.keyColor.addEventListener('input', () => { const it = cur(); if (it) { it.key = hex2rgb(el.keyColor.value); scheduleRender(); } });
el.btnPick.addEventListener('click', () => {
  S.picking = !S.picking; el.btnPick.classList.toggle('on', S.picking); render();
});
el.btnKeyAll.addEventListener('click', () => {
  const it = cur(); if (!it) return;
  S.items.forEach((x) => { x.key = it.key.slice(); });
  keyCache = null; toast('Cor aplicada em todas as imagens.', 2500); render();
});
el.rngTol.addEventListener('input', () => { S.tol = +el.rngTol.value; el.outTol.textContent = S.tol; scheduleRender(); });
el.rngSoft.addEventListener('input', () => { S.soft = +el.rngSoft.value; el.outSoft.textContent = S.soft; scheduleRender(); });
el.chkContig.addEventListener('change', () => { S.contig = el.chkContig.checked; scheduleRender(); });

el.swatches.addEventListener('click', (e) => {
  const b = e.target.closest('button.sw'); if (!b) return;
  S.bg = b.dataset.bg;
  el.swatches.querySelectorAll('.sw').forEach((x) => x.classList.remove('on'));
  b.classList.add('on'); applyBg();
});
el.bgCustom.addEventListener('input', () => {
  S.bg = el.bgCustom.value;
  const lab = el.bgCustom.parentElement;
  el.swatches.querySelectorAll('.sw').forEach((x) => x.classList.remove('on'));
  lab.classList.add('on', 'has'); lab.style.setProperty('--c', S.bg); applyBg();
});

function fmtUI() {
  el.qField.hidden = S.fmt === 'png';
  el.fmtNote.textContent = S.fmt === 'png' ? 'PNG não perde qualidade e mantém a transparência.'
    : S.fmt === 'webp' ? 'WebP mantém a transparência com arquivo bem menor.'
    : 'JPG não tem transparência: o fundo transparente vira branco.';
}
el.selFmt.addEventListener('change', () => { S.fmt = el.selFmt.value; fmtUI(); });
el.selSize.addEventListener('change', () => { S.size = el.selSize.value; });
el.rngQ.addEventListener('input', () => { S.q = +el.rngQ.value; el.outQ.textContent = S.q; });
el.chkTrim.addEventListener('change', () => { S.trim = el.chkTrim.checked; });
fmtUI();

el.btnRunOne.addEventListener('click', runOne);
el.btnRunAll.addEventListener('click', runAll);
el.btnDl.addEventListener('click', downloadOne);
el.btnZip.addEventListener('click', downloadZip);
el.btnAdd.addEventListener('click', () => el.fileInput.click());
el.btnClear.addEventListener('click', clearAll);

/* ---------- entrada de arquivos ---------- */
el.fileInput.addEventListener('change', () => { if (el.fileInput.files.length) addFiles(el.fileInput.files); el.fileInput.value = ''; });
el.dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); } });

const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; document.body.classList.add('dragging'); });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragging'); });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
  if (!S.busy) addFiles(e.dataTransfer.files);
});
window.addEventListener('paste', (e) => {
  const files = e.clipboardData && e.clipboardData.files;
  if (files && files.length && !S.busy) addFiles(files);
});

let rz = 0;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { const it = cur(); if (it && !el.work.hidden) fitFrame(it); }, 80); });
})();
