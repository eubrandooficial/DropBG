/* ========================================================
   DropBG — Motor de Remoção & Retoque Manual no Navegador
   - IA Leve: U²-Netp via onnxruntime-web (~4,5 MB, cached)
   - Cor Única Chroma: 100% Canvas local
   - Retoque Avançado: Borracha (Erase) & Pincel de Restauração com Undo
   ======================================================== */

(() => {
'use strict';

const $ = (s) => document.querySelector(s);
const el = {
  intro: $('#intro'), work: $('#work'), dropzone: $('#dropzone'), fileInput: $('#fileInput'),
  stage: $('#stage'), frame: $('#frame'), origImg: $('#origImg'), resLayer: $('#resLayer'), resCv: $('#resCv'),
  divider: $('#divider'), scanSweep: $('#scanSweep'),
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
  
  // Ferramentas de Retoque / Pincel
  brushBar: $('#brushBar'), btnOpenBrush: $('#btnOpenBrush'), btnToolErase: $('#btnToolErase'),
  btnToolRestore: $('#btnToolRestore'), brushSize: $('#brushSize'), brushSizeVal: $('#brushSizeVal'),
  btnBrushUndo: $('#btnBrushUndo'), btnBrushReset: $('#btnBrushReset'), btnBrushDone: $('#btnBrushDone'),
  brushCursor: $('#brushCursor'),
  chkClean: $('#chkClean')
};

// Estado da aplicação
const S = {
  items: [],
  sel: null,
  mode: 'ai',
  bg: 'transparent',
  model: 'u2netp',
  cleanDetached: true,
  fmt: 'png',
  q: 92,
  size: 'orig',
  trim: false,
  tol: 28,
  soft: 18,
  contig: true,
  busy: false,
  cancel: false,
  picking: false,
  cmp: 0,
  prefix: '',
  batch: null,

  // Estado do Retoque / Pincel
  brushActive: false,
  brushTool: 'erase', // 'erase' ou 'restore'
  brushRadius: 28,
  isPainting: false,
  lastPoint: null,
  undoStack: [],
  maxUndo: 15
};

let uid = 0;

/* ---------- Utilitários ---------- */
const ic = (id) => `<svg class="ic"><use href="#i-${id}"/></svg>`;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const cur = () => S.items.find((i) => i.id === S.sel) || null;
const hex2rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgb2hex = (c) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const fmtBytes = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

function toast(msg, ms = 4500) {
  const t = document.createElement('div');
  t.className = 'toast-item';
  t.innerHTML = ic('spark') + `<span>${msg}</span>`;
  el.toasts.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    t.style.transform = 'translateY(10px)';
    t.style.transition = 'all 0.2s ease';
    setTimeout(() => t.remove(), 250);
  }, ms);
}

function saveAs(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 6000);
}

/* ---------- Consentimento / Termos ---------- */
const CKEY = 'dropbg_consent_v2';
const hasConsent = () => { try { return localStorage.getItem(CKEY) === '1'; } catch (e) { return false; } };
function openConsent() { el.consent.hidden = false; }
el.btnAccept.addEventListener('click', () => {
  try { localStorage.setItem(CKEY, '1'); } catch (e) {}
  el.consent.hidden = true;
});
el.btnTerms.addEventListener('click', () => openConsent());
if (!hasConsent()) openConsent();

/* ---------- Compactador ZIP Puro (Sem dependências) ---------- */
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

/* ---------- Algoritmo de Cor Única (Chroma Key) ---------- */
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

/* ========================================================
   MOTOR DE IA LEVE — U²-Netp via onnxruntime-web
   O modelo (~4,5 MB) é baixado apenas na PRIMEIRA execução.
   Depois disso fica salvo no Cache API do navegador para sempre
   (até o usuário limpar os dados do site).
   ======================================================== */

const MODEL_URL = './u2netp.onnx'; // colocado na raiz do repo
const MODEL_CACHE = 'dropbg-model-u2netp-v1';
const INFER_SIZE = 320;
const MASK_THRESHOLD_LOW = 0.16;
const MASK_THRESHOLD_HIGH = 0.78;

let sessionPromise = null;

// Baixa o modelo com progresso e armazena no Cache API
async function loadModelBuffer(onProgress) {
  // 1) Tenta do cache do navegador
  try {
    const cache = await caches.open(MODEL_CACHE);
    const cached = await cache.match(MODEL_URL);
    if (cached) {
      if (onProgress) onProgress(1, 0, 0);
      return await cached.arrayBuffer();
    }
  } catch (e) {
    console.warn('Cache API indisponível:', e);
  }

  // 2) Baixa do servidor
  const response = await fetch(MODEL_URL);
  if (!response.ok) {
    throw new Error('Não foi possível baixar o modelo de IA (HTTP ' + response.status + '). Verifique se u2netp.onnx está na raiz do repositório.');
  }

  // 3) Salva no Cache API (antes de consumir o stream)
  try {
    const cache = await caches.open(MODEL_CACHE);
    cache.put(MODEL_URL, response.clone());
  } catch (e) {
    console.warn('Não foi possível salvar o modelo no cache:', e);
  }

  // 4) Lê com progresso
  const total = +(response.headers.get('content-length') || 0);
  if (!response.body) return await response.arrayBuffer();

  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (onProgress && total) onProgress(received / total, received, total);
  }
  const buffer = new Uint8Array(received);
  let off = 0;
  for (const chunk of chunks) { buffer.set(chunk, off); off += chunk.length; }
  return buffer.buffer;
}

async function getSession(onProgress) {
  if (sessionPromise) return sessionPromise;
  if (typeof ort === 'undefined') {
    throw new Error('Biblioteca de IA não carregada. Verifique sua conexão e recarregue a página.');
  }
  sessionPromise = (async () => {
    const buffer = await loadModelBuffer(onProgress);
    const session = await ort.InferenceSession.create(buffer, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all'
    });
    return session;
  })();
  // Se falhar, permite tentar de novo na próxima execução
  sessionPromise.catch(() => { sessionPromise = null; });
  return sessionPromise;
}

/* ---------- Progresso ---------- */
function showProg(text, frac) {
  el.procOver.hidden = false;
  el.scanSweep.hidden = false;
  el.procText.textContent = text;
  el.procBar.style.width = (frac == null ? 100 : clamp(frac, 0, 1) * 100) + '%';
}
function hideProg() {
  el.procOver.hidden = true;
  el.scanSweep.hidden = true;
}
function itemProg(text, frac) {
  const total = S.batch ? (S.batch.i + frac) / S.batch.n : frac;
  showProg(S.prefix + text, total);
}

/* ---------- Limpeza de fragmentos desconectados ----------
   Atua na máscara pequena da IA (320x320), não na foto original.
   Preserva o maior componente e componentes secundários relevantes,
   removendo pontinhos/letras isoladas que costumam sobrar no fundo.
   Não é OCR: texto encostado no objeto continua fazendo parte do recorte.
   --------------------------------------------------------------- */
function cleanDetachedComponents(maskCanvas) {
  const w = maskCanvas.width, h = maskCanvas.height, n = w * h;
  const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const labels = new Int32Array(n);
  const stack = new Int32Array(n);
  const sizes = [0];
  let component = 0, largest = 0;
  for (let start = 0; start < n; start++) {
    if (labels[start] || px[start * 4] < 72) continue;
    component++;
    let sp = 0, area = 0;
    labels[start] = component;
    stack[sp++] = start;
    while (sp) {
      const idx = stack[--sp]; area++;
      const x = idx % w;
      let ni;
      if (x > 0) { ni = idx - 1; if (!labels[ni] && px[ni * 4] >= 72) { labels[ni] = component; stack[sp++] = ni; } }
      if (x < w - 1) { ni = idx + 1; if (!labels[ni] && px[ni * 4] >= 72) { labels[ni] = component; stack[sp++] = ni; } }
      if (idx >= w) { ni = idx - w; if (!labels[ni] && px[ni * 4] >= 72) { labels[ni] = component; stack[sp++] = ni; } }
      if (idx < n - w) { ni = idx + w; if (!labels[ni] && px[ni * 4] >= 72) { labels[ni] = component; stack[sp++] = ni; } }
    }
    sizes[component] = area;
    if (area > largest) largest = area;
  }
  if (!largest) return;
  const minArea = Math.max(14, Math.round(largest * 0.004));
  const keep = new Uint8Array(component + 1);
  for (let c = 1; c <= component; c++) keep[c] = sizes[c] >= minArea ? 1 : 0;
  for (let i = 0; i < n; i++) {
    if (labels[i] && !keep[labels[i]]) { px[i * 4] = 0; px[i * 4 + 1] = 0; px[i * 4 + 2] = 0; }
  }
  ctx.putImageData(image, 0, 0);
}

/* ---------- Inferência U²-Netp ---------- */
async function runAI(it) {
  it.status = 'proc';
  refreshStrip();

  try {
    // 1) Carrega (ou recupera do cache) a sessão ONNX
    const session = await getSession((pct, loaded, total) => {
      if (total > 0) {
        itemProg(`Baixando IA ${Math.round(pct * 100)}% (${fmtBytes(loaded)} / ${fmtBytes(total)})`, pct * 0.45);
      } else {
        itemProg('Carregando IA do cache...', 0.45);
      }
    });

    itemProg('Pré-processando imagem...', 0.5);

    // 2) Ajusta para 320x320 preservando a proporção (letterbox).
    //    A versão anterior esticava fotos retangulares e deformava o objeto.
    const bmp = await createImageBitmap(it.file);
    const inCanvas = mk(INFER_SIZE, INFER_SIZE);
    const inCtx = inCanvas.getContext('2d', { willReadFrequently: true });
    inCtx.fillStyle = '#808080';
    inCtx.fillRect(0, 0, INFER_SIZE, INFER_SIZE);
    const fitScale = Math.min(INFER_SIZE / bmp.width, INFER_SIZE / bmp.height);
    const fitW = Math.max(1, Math.round(bmp.width * fitScale));
    const fitH = Math.max(1, Math.round(bmp.height * fitScale));
    const padX = Math.floor((INFER_SIZE - fitW) / 2);
    const padY = Math.floor((INFER_SIZE - fitH) / 2);
    inCtx.drawImage(bmp, 0, 0, bmp.width, bmp.height, padX, padY, fitW, fitH);
    const imgData = inCtx.getImageData(0, 0, INFER_SIZE, INFER_SIZE);
    const src = imgData.data;

    // 3) Normaliza com média/desvio ImageNet em layout NCHW
    const N = INFER_SIZE * INFER_SIZE;
    const mean = [0.485, 0.456, 0.406];
    const std = [0.229, 0.224, 0.225];
    const tensorData = new Float32Array(3 * N);
    for (let i = 0; i < N; i++) {
      const p = i * 4;
      tensorData[i]         = (src[p]     / 255 - mean[0]) / std[0];
      tensorData[N + i]     = (src[p + 1] / 255 - mean[1]) / std[1];
      tensorData[2 * N + i] = (src[p + 2] / 255 - mean[2]) / std[2];
    }

    itemProg('Processando com IA...', 0.6);

    // 4) Roda a inferência
    const inputName = session.inputNames[0];
    const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, INFER_SIZE, INFER_SIZE]);
    const results = await session.run({ [inputName]: inputTensor });

    // 5) Pega a máscara de saída (prefere '1959', que é o d0 do U²-Netp)
    const outputName = ('1959' in results) ? '1959' : session.outputNames[0];
    const maskTensor = results[outputName];
    const rawMask = maskTensor.data;
    const flatMask = rawMask.length === N ? rawMask : rawMask.slice(0, N);

    // 6) Min-max normalize (padrão do rembg para U²-Net)
    let mx = -Infinity, mn = Infinity;
    for (let i = 0; i < N; i++) {
      const v = flatMask[i];
      if (v > mx) mx = v;
      if (v < mn) mn = v;
    }
    const range = mx - mn;
    const maskValues = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      maskValues[i] = range > 0 ? (flatMask[i] - mn) / range : 0;
    }

    itemProg('Aplicando máscara...', 0.85);

    // 7) Desenha a máscara em 320×320 (grayscale)
    const maskCanvas = mk(INFER_SIZE, INFER_SIZE);
    const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
    const maskImg = maskCtx.createImageData(INFER_SIZE, INFER_SIZE);
    for (let i = 0; i < N; i++) {
      // Curva suave: limpa ruído de baixa confiança sem criar um contorno duro.
      const t = clamp((maskValues[i] - MASK_THRESHOLD_LOW) / (MASK_THRESHOLD_HIGH - MASK_THRESHOLD_LOW), 0, 1);
      const smooth = t * t * (3 - 2 * t);
      const v = Math.round(smooth * 255);
      maskImg.data[i * 4] = v;
      maskImg.data[i * 4 + 1] = v;
      maskImg.data[i * 4 + 2] = v;
      maskImg.data[i * 4 + 3] = 255;
    }
    maskCtx.putImageData(maskImg, 0, 0);
    if (S.cleanDetached) cleanDetachedComponents(maskCanvas);

    // 8) Recorta a região útil do letterbox e amplia para a resolução original.
    //    Assim a máscara volta exatamente à proporção da foto sem deslocamento.
    const W = bmp.width, H = bmp.height;
    const scaledMask = mk(W, H);
    const scaledCtx = scaledMask.getContext('2d', { willReadFrequently: true });
    scaledCtx.imageSmoothingEnabled = true;
    scaledCtx.imageSmoothingQuality = 'high';
    scaledCtx.drawImage(maskCanvas, padX, padY, fitW, fitH, 0, 0, W, H);
    const scaledData = scaledCtx.getImageData(0, 0, W, H).data;

    // 9) Aplica a máscara como canal alpha na foto original
    const outCanvas = mk(W, H);
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    outCtx.drawImage(bmp, 0, 0);
    const outImg = outCtx.getImageData(0, 0, W, H);
    for (let i = 0; i < W * H; i++) {
      outImg.data[i * 4 + 3] = scaledData[i * 4];
    }
    outCtx.putImageData(outImg, 0, 0);

    if (bmp.close) bmp.close();

    // 10) Converte em PNG Blob
    const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Falha ao gerar PNG do recorte.');

    it.ai = blob;
    aiCache = null;
    it.aiModel = S.model;
    it.maskCanvas = null; // reinicia máscara de retoque manual
    it.status = 'done';
  } catch (e) {
    it.status = 'err';
    console.error('Erro na IA:', e);
    throw e;
  } finally {
    refreshStrip();
  }
}

/* ---------- Gestão de Arquivos ---------- */
async function addFiles(files) {
  const list = [...files].filter((f) => f.type && f.type.startsWith('image/'));
  if (!list.length) { toast('Nenhuma imagem compatível foi selecionada.'); return; }
  let added = 0;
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
        status: 'idle', ai: null, aiModel: '', maskCanvas: null
      };
      if (bmp.close) bmp.close();
      S.items.push(it);
      added++;
    } catch (e) { console.warn('Erro ao ler', file.name, e); }
  }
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
    exitBrushMode();
    S.sel = null; el.work.hidden = true; el.intro.hidden = false; return;
  }
  if (S.sel === id) S.sel = S.items[Math.min(i, S.items.length - 1)].id;
  refreshStrip(); updateButtons(); syncKeyUI(); render();
}

function clearAll() {
  if (S.busy) return;
  if (S.items.length > 1 && !confirm('Remover todas as imagens da lista?')) return;
  exitBrushMode();
  S.items.forEach((i) => URL.revokeObjectURL(i.url));
  S.items = []; S.sel = null; srcCache = null; keyCache = null; aiCache = null;
  el.work.hidden = true; el.intro.hidden = false;
}

/* ---------- Caches & Decodificação ---------- */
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

async function getRawCutout(it) {
  if (S.mode === 'ai') {
    if (!it.ai) return null;
    if (aiCache && aiCache.id === it.id && aiCache.blob === it.ai) return aiCache.canvas;
    const canvas = await decodeFull(it.ai);
    aiCache = { id: it.id, blob: it.ai, canvas };
    return canvas;
  }
  const s = await loadSrc(it);
  return chroma(s.canvas, it.key, S.tol, S.soft, S.contig);
}

// Inicializa a máscara de edição a partir do recorte atual
async function ensureMask(it) {
  if (it.maskCanvas) return it.maskCanvas;
  const raw = await getRawCutout(it);
  if (!raw) return null;
  const m = mk(raw.width, raw.height);
  const mx = m.getContext('2d');
  mx.drawImage(raw, 0, 0);
  it.maskCanvas = m;
  return m;
}

// Produz o resultado combinando a foto original e a máscara
async function getFinalCanvas(it) {
  const raw = await getRawCutout(it);
  if (!raw) return null;
  if (!it.maskCanvas) return raw;

  const out = mk(it.w, it.h);
  const ox = out.getContext('2d');
  const src = await loadSrc(it);

  ox.drawImage(src.canvas, 0, 0);
  ox.globalCompositeOperation = 'destination-in';
  ox.drawImage(it.maskCanvas, 0, 0, it.w, it.h);
  ox.globalCompositeOperation = 'source-over';
  return out;
}

/* ---------- Renderização do Canvas e Prévia ---------- */
let renderTok = 0;
function scheduleRender() {
  requestAnimationFrame(() => render());
}

function fitFrame(it) {
  const r = el.stage.getBoundingClientRect();
  const maxW = Math.max(60, r.width - 48), maxH = Math.max(60, r.height - 32);
  const sc = Math.min(maxW / it.w, maxH / it.h, 4);
  el.frame.style.width = Math.max(40, Math.round(it.w * sc)) + 'px';
  el.frame.style.height = Math.max(40, Math.round(it.h * sc)) + 'px';
}

function applyBg() {
  const res = el.resLayer;
  if (S.bg === 'transparent') {
    res.classList.add('checker');
    res.style.backgroundColor = '';
  } else {
    res.classList.remove('checker');
    res.style.backgroundColor = S.bg;
  }
}

function applyCmp() {
  el.frame.style.setProperty('--p', S.cmp + '%');
}

function updateInfo(it) {
  el.fName.textContent = it.name;
  el.fMeta.textContent = `${it.w} × ${it.h} px • ${fmtBytes(it.file.size)}`;
}

function updateHint(hasRes) {
  if (S.brushActive) {
    el.hint.textContent = S.brushTool === 'erase' 
      ? 'Passe a borracha sobre as imperfeições para apagá-las.' 
      : 'Passe o pincel sobre partes apagadas para trazê-las de volta.';
  } else if (S.picking) {
    el.hint.textContent = 'Clique sobre a cor de fundo na imagem para selecioná-la.';
  } else if (S.mode === 'ai' && !hasRes) {
    el.hint.textContent = 'Clique em "Remover fundo" para que a IA processe este recorte.';
  } else {
    el.hint.textContent = 'Arraste a barra para comparar o recorte com a foto original.';
  }
}

async function render() {
  const tok = ++renderTok;
  const it = cur();
  if (!it || el.work.hidden) return;
  updateInfo(it);
  fitFrame(it);

  if (el.origImg.dataset.id !== String(it.id)) {
    el.origImg.src = it.url;
    el.origImg.dataset.id = String(it.id);
  }

  let finalCv = null;
  try {
    finalCv = await getFinalCanvas(it);
  } catch (e) { console.error(e); }

  if (tok !== renderTok) return;

  if (finalCv) {
    if (el.resCv.width !== finalCv.width || el.resCv.height !== finalCv.height) {
      el.resCv.width = finalCv.width;
      el.resCv.height = finalCv.height;
    }
    const x = el.resCv.getContext('2d');
    x.clearRect(0, 0, finalCv.width, finalCv.height);
    x.drawImage(finalCv, 0, 0);
  }

  el.frame.classList.toggle('no-res', !finalCv || S.picking);
  el.frame.classList.toggle('picking', S.picking);
  el.frame.classList.toggle('brush-active', S.brushActive);

  applyBg();
  applyCmp();
  updateHint(!!finalCv);
  updateButtons();
}

/* ---------- Modo Borracha / Pincel Manual ---------- */
async function enterBrushMode() {
  const it = cur();
  if (!it) return;
  if (!it.ai && S.mode === 'ai') {
    toast('Remova o fundo com IA primeiro antes de usar o retoque manual.');
    return;
  }
  await ensureMask(it);
  S.brushActive = true;
  S.cmp = 0;
  S.undoStack = [];
  saveUndoState();
  el.brushBar.hidden = false;
  el.brushCursor.hidden = false;
  updateBrushCursorSize();
  render();
}

function exitBrushMode() {
  S.brushActive = false;
  S.isPainting = false;
  el.brushBar.hidden = true;
  el.brushCursor.hidden = true;
  render();
}

function saveUndoState() {
  const it = cur();
  if (!it || !it.maskCanvas) return;
  const m = it.maskCanvas;
  const copy = mk(m.width, m.height);
  copy.getContext('2d').drawImage(m, 0, 0);
  S.undoStack.push(copy);
  if (S.undoStack.length > S.maxUndo) S.undoStack.shift();
}

function undoBrush() {
  const it = cur();
  if (!it || !it.maskCanvas || S.undoStack.length <= 1) return;
  S.undoStack.pop();
  const prev = S.undoStack[S.undoStack.length - 1];
  const mx = it.maskCanvas.getContext('2d');
  mx.clearRect(0, 0, it.maskCanvas.width, it.maskCanvas.height);
  mx.drawImage(prev, 0, 0);
  render();
}

function resetBrush() {
  const it = cur();
  if (!it) return;
  it.maskCanvas = null;
  ensureMask(it).then(() => {
    S.undoStack = [];
    saveUndoState();
    render();
  });
}

function updateBrushCursorSize() {
  const rect = el.frame.getBoundingClientRect();
  const it = cur();
  if (!it) return;
  const scale = rect.width / it.w;
  const displaySize = Math.max(6, S.brushRadius * scale * 2);
  el.brushCursor.style.width = displaySize + 'px';
  el.brushCursor.style.height = displaySize + 'px';
}

function applyStroke(p1, p2) {
  const it = cur();
  if (!it || !it.maskCanvas) return;
  const mx = it.maskCanvas.getContext('2d');
  mx.save();
  mx.lineCap = 'round';
  mx.lineJoin = 'round';
  mx.lineWidth = S.brushRadius * 2;

  if (S.brushTool === 'erase') {
    mx.globalCompositeOperation = 'destination-out';
    mx.beginPath();
    mx.moveTo(p1.x, p1.y);
    mx.lineTo(p2.x, p2.y);
    mx.stroke();
  } else {
    mx.globalCompositeOperation = 'source-over';
    mx.fillStyle = '#000000';
    mx.strokeStyle = '#000000';
    mx.beginPath();
    mx.moveTo(p1.x, p1.y);
    mx.lineTo(p2.x, p2.y);
    mx.stroke();
  }
  mx.restore();
}

function frameToCanvasCoords(e) {
  const r = el.frame.getBoundingClientRect();
  const it = cur();
  const fx = clamp((e.clientX - r.left) / r.width, 0, 1);
  const fy = clamp((e.clientY - r.top) / r.height, 0, 1);
  return { x: fx * it.w, y: fy * it.h };
}

/* Eventos da Borracha */
el.btnOpenBrush.addEventListener('click', enterBrushMode);
el.btnBrushDone.addEventListener('click', exitBrushMode);
el.btnBrushUndo.addEventListener('click', undoBrush);
el.btnBrushReset.addEventListener('click', resetBrush);

el.btnToolErase.addEventListener('click', () => {
  S.brushTool = 'erase';
  el.btnToolErase.classList.add('on');
  el.btnToolRestore.classList.remove('on');
  updateHint(true);
});

el.btnToolRestore.addEventListener('click', () => {
  S.brushTool = 'restore';
  el.btnToolRestore.classList.add('on');
  el.btnToolErase.classList.remove('on');
  updateHint(true);
});

el.brushSize.addEventListener('input', () => {
  S.brushRadius = +el.brushSize.value;
  el.brushSizeVal.textContent = S.brushRadius + 'px';
  updateBrushCursorSize();
});

/* ---------- Miniaturas e Fila ---------- */
function refreshStrip() {
  el.strip.textContent = '';
  for (const it of S.items) {
    const d = document.createElement('div');
    d.className = 'thumb-card' + (it.id === S.sel ? ' on' : '') + (it.status === 'done' ? ' done' : '') + (it.status === 'proc' ? ' proc' : '') + (it.status === 'err' ? ' err' : '');
    d.dataset.id = it.id; d.tabIndex = 0; d.title = it.name;
    d.style.backgroundImage = 'url(' + it.thumb + ')';
    d.innerHTML = `<span class="badge">${ic(it.status === 'err' ? 'x' : 'check')}</span><button type="button" class="rm" aria-label="Remover" data-rm="1">${ic('x')}</button>`;
    el.strip.appendChild(d);
  }
}

el.strip.addEventListener('click', (e) => {
  const t = e.target.closest('.thumb-card'); if (!t) return;
  const id = +t.dataset.id;
  if (e.target.closest('[data-rm]')) { removeItem(id); return; }
  selectItem(id);
});

function selectItem(id) {
  if (S.sel === id) return;
  exitBrushMode();
  S.sel = id; S.picking = false;
  el.strip.querySelectorAll('.thumb-card').forEach((n) => n.classList.toggle('on', +n.dataset.id === id));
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
  el.btnRunOne.querySelector('span').textContent = it && it.ai ? 'Refazer IA' : 'Remover fundo';
  const stopMode = S.busy && !!S.batch;
  el.btnRunAll.disabled = (!S.items.length) || (S.busy && !stopMode);
  el.btnRunAll.innerHTML = stopMode ? ic('stop') + '<span>Interromper</span>' : ic('spark') + '<span>Remover de todas as fotos</span>';
  el.btnDl.disabled = S.busy || !it;
  el.btnZip.disabled = S.busy || !S.items.length;
  el.btnZip.hidden = S.items.length < 2;
  el.btnClear.disabled = S.busy;
  el.btnAdd.disabled = S.busy;
  el.btnOpenBrush.disabled = S.busy || !it;
}

/* ---------- Ações de Processamento ---------- */
async function withBusy(fn) {
  if (S.busy) return;
  S.busy = true; updateButtons(); showProg('Inicializando...', 0);
  try { await fn(); }
  catch (e) {
    console.error(e);
    toast('Ocorreu um imprevisto ao processar. Verifique sua conexão de rede.', 6000);
  } finally {
    S.busy = false; S.prefix = ''; S.batch = null; hideProg();
    refreshStrip(); updateButtons(); render();
  }
}

function runOne() {
  const it = cur(); if (!it) return;
  exitBrushMode();
  withBusy(async () => { await runAI(it); S.cmp = 0; });
}

async function runAll() {
  if (S.busy) { S.cancel = true; return; }
  exitBrushMode();
  const todo = S.items.filter((i) => !i.ai || i.aiModel !== S.model);
  if (!todo.length) { toast('Todas as fotos já estão processadas.'); return; }
  S.cancel = false;
  await withBusy(async () => {
    let ok = 0, bad = 0;
    for (let i = 0; i < todo.length; i++) {
      if (S.cancel) break;
      S.batch = { i, n: todo.length };
      S.prefix = todo.length > 1 ? `Foto ${i + 1} de ${todo.length} — ` : '';
      updateButtons();
      try { await runAI(todo[i]); ok++; } catch (e) { bad++; }
    }
    S.cmp = 0;
    toast(`${ok} foto(s) finalizada(s)${bad ? `, ${bad} com falha` : ''}.`);
  });
}

/* ---------- Exportação e Downloads ---------- */
function trimCanvas(c) {
  const w = c.width, h = c.height;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return c;
  if (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1) return c;
  const o = mk(x1 - x0 + 1, y1 - y0 + 1);
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o;
}

async function exportBlob(it) {
  let c = await getFinalCanvas(it);
  if (!c) throw new Error('Imagem não pronta para exportação.');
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
  if (!blob) throw new Error('Falha ao gerar o arquivo.');
  return blob;
}

const extOf = (blob) => ({ 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[blob.type] || 'png');
const baseName = (n) => n.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '_') || 'imagem';

function downloadOne() {
  const it = cur(); if (!it) return;
  withBusy(async () => {
    showProg('Exportando em alta resolução...', null);
    const blob = await exportBlob(it);
    saveAs(blob, `${baseName(it.name)}-sem-fundo.${extOf(blob)}`);
    toast('Download concluído com sucesso!');
  });
}

function downloadZip() {
  if (!S.items.length) return;
  S.cancel = false;
  withBusy(async () => {
    const files = []; const used = new Set(); const n = S.items.length;
    for (let i = 0; i < n; i++) {
      const it = S.items[i];
      S.batch = { i, n }; S.prefix = `Foto ${i + 1} de ${n} — `;
      itemProg('Exportando...', 0.85);
      const blob = await exportBlob(it);
      let name = `${baseName(it.name)}-sem-fundo.${extOf(blob)}`, k = 2;
      while (used.has(name.toLowerCase())) name = `${baseName(it.name)}-sem-fundo-${k++}.${extOf(blob)}`;
      used.add(name.toLowerCase());
      files.push({ name, blob });
    }
    S.batch = null; S.prefix = '';
    showProg('Comprimindo pacote ZIP...', null);
    const zip = await makeZip(files);
    saveAs(zip, `DropBG-${files.length}-imagens.zip`);
    toast(`ZIP pronto com ${files.length} imagens.`);
  });
}

/* ---------- Interações com Mouse / Touch no Frame ---------- */
let draggingDivider = false;

function moveCmp(e) {
  const r = el.frame.getBoundingClientRect();
  S.cmp = clamp((e.clientX - r.left) / r.width * 100, 0, 100);
  applyCmp();
}

async function pickAt(e) {
  const it = cur(); if (!it) return;
  const r = el.frame.getBoundingClientRect();
  const fx = clamp((e.clientX - r.left) / r.width, 0, 0.9999);
  const fy = clamp((e.clientY - r.top) / r.height, 0, 0.9999);
  const s = await loadSrc(it);
  const px = s.canvas.getContext('2d', { willReadFrequently: true })
    .getImageData(Math.floor(fx * s.canvas.width), Math.floor(fy * s.canvas.height), 1, 1).data;
  it.key = [px[0], px[1], px[2]];
  S.picking = false; el.btnPick.classList.remove('on');
  syncKeyUI(); render();
}

el.frame.addEventListener('pointerdown', (e) => {
  if (!cur() || S.busy) return;
  if (S.picking) { pickAt(e); return; }

  if (S.brushActive) {
    S.isPainting = true;
    saveUndoState();
    const pt = frameToCanvasCoords(e);
    S.lastPoint = pt;
    applyStroke(pt, pt);
    render();
    try { el.frame.setPointerCapture(e.pointerId); } catch (err) {}
    return;
  }

  if (el.frame.classList.contains('no-res')) return;
  draggingDivider = true;
  try { el.frame.setPointerCapture(e.pointerId); } catch (err) {}
  moveCmp(e);
});

el.frame.addEventListener('pointermove', (e) => {
  if (S.brushActive) {
    const r = el.frame.getBoundingClientRect();
    el.brushCursor.style.left = (e.clientX - r.left) + 'px';
    el.brushCursor.style.top = (e.clientY - r.top) + 'px';
    if (S.isPainting) {
      const pt = frameToCanvasCoords(e);
      applyStroke(S.lastPoint, pt);
      S.lastPoint = pt;
      scheduleRender();
    }
    return;
  }
  if (draggingDivider) moveCmp(e);
});

const endPointerAction = (e) => {
  if (S.brushActive && S.isPainting) {
    S.isPainting = false;
    S.lastPoint = null;
    render();
  }
  draggingDivider = false;
};

el.frame.addEventListener('pointerup', endPointerAction);
el.frame.addEventListener('pointercancel', endPointerAction);

/* Atalho de Teclado: Ctrl+Z para desfazer pincel */
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    if (S.brushActive) {
      e.preventDefault();
      undoBrush();
    }
  }
});

/* ---------- Controles do Painel Lateral ---------- */
el.segMode.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]'); if (!b) return;
  exitBrushMode();
  S.mode = b.dataset.mode; S.picking = false;
  el.segMode.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  el.optsAi.hidden = S.mode !== 'ai'; el.optsKey.hidden = S.mode !== 'key';
  syncKeyUI(); updateButtons(); render();
});

el.selModel.addEventListener('change', () => { S.model = el.selModel.value; });
if (el.chkClean) el.chkClean.addEventListener('change', () => { S.cleanDetached = el.chkClean.checked; });
el.keyColor.addEventListener('input', () => {
  const it = cur(); if (it) { it.key = hex2rgb(el.keyColor.value); scheduleRender(); }
});
el.btnPick.addEventListener('click', () => {
  S.picking = !S.picking; el.btnPick.classList.toggle('on', S.picking); render();
});
el.btnKeyAll.addEventListener('click', () => {
  const it = cur(); if (!it) return;
  S.items.forEach((x) => { x.key = it.key.slice(); });
  toast('Cor replicada para todas as fotos.'); render();
});

el.rngTol.addEventListener('input', () => { S.tol = +el.rngTol.value; el.outTol.textContent = S.tol; scheduleRender(); });
el.rngSoft.addEventListener('input', () => { S.soft = +el.rngSoft.value; el.outSoft.textContent = S.soft; scheduleRender(); });
el.chkContig.addEventListener('change', () => { S.contig = el.chkContig.checked; scheduleRender(); });

el.swatches.addEventListener('click', (e) => {
  const b = e.target.closest('button.swatch-btn'); if (!b) return;
  S.bg = b.dataset.bg;
  el.swatches.querySelectorAll('.swatch-btn').forEach((x) => x.classList.remove('on'));
  b.classList.add('on'); applyBg();
});
el.bgCustom.addEventListener('input', () => {
  S.bg = el.bgCustom.value;
  const lab = el.bgCustom.parentElement;
  el.swatches.querySelectorAll('.swatch-btn').forEach((x) => x.classList.remove('on'));
  lab.classList.add('on'); applyBg();
});

function fmtUI() {
  el.qField.hidden = S.fmt === 'png';
  el.fmtNote.textContent = S.fmt === 'png' ? 'PNG mantém a transparência sem qualquer compressão destrutiva.'
    : S.fmt === 'webp' ? 'WebP combina compressão moderna e transparência com arquivo bem leve.'
    : 'JPG não possui suporte à transparência: o fundo vazio será exportado em branco.';
}
el.selFmt.addEventListener('change', () => { S.fmt = el.selFmt.value; fmtUI(); });
el.selSize.addEventListener('change', () => { S.size = el.selSize.value; });
el.rngQ.addEventListener('input', () => { S.q = +el.rngQ.value; el.outQ.textContent = S.q + '%'; });
el.chkTrim.addEventListener('change', () => { S.trim = el.chkTrim.checked; });
fmtUI();

el.btnRunOne.addEventListener('click', runOne);
el.btnRunAll.addEventListener('click', runAll);
el.btnDl.addEventListener('click', downloadOne);
el.btnZip.addEventListener('click', downloadZip);
el.btnAdd.addEventListener('click', () => el.fileInput.click());
el.btnClear.addEventListener('click', clearAll);

/* ---------- Eventos de Entrada e Drag & Drop ---------- */
el.fileInput.addEventListener('change', () => {
  if (el.fileInput.files.length) addFiles(el.fileInput.files);
  el.fileInput.value = '';
});
el.dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); }
});

const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); el.dropzone.classList.add('dragover'); } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) el.dropzone.classList.remove('dragover'); });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  el.dropzone.classList.remove('dragover');
  if (!S.busy) addFiles(e.dataTransfer.files);
});
window.addEventListener('paste', (e) => {
  const files = e.clipboardData && e.clipboardData.files;
  if (files && files.length && !S.busy) addFiles(files);
});

let rzTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(rzTimer);
  rzTimer = setTimeout(() => {
    const it = cur();
    if (it && !el.work.hidden) {
      fitFrame(it);
      if (S.brushActive) updateBrushCursorSize();
    }
  }, 80);
});

})();