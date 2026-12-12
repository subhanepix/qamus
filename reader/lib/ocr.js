// OCR layer. Everything above it only sees recognize(image) → { text, confidence }, so the
// engine can be swapped (for example, a native wrapper's Vision API) by calling setOcrEngine.
// The default engine is Tesseract 5 compiled to WebAssembly, run fully on the device.

const VENDOR = new URL('../vendor/tesseract/', import.meta.url).href;

let engine = null;

/** Replaces the OCR engine. An engine is { name, recognize(canvas, onProgress) → {text, confidence} }. */
export function setOcrEngine(e) { engine = e; }

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
}

/** Tesseract (Apache-2.0), with the Arabic "fast" model shipped alongside the app. */
export function tesseractEngine() {
  let workerP = null, progress = () => {};
  const start = async () => {
    if (!globalThis.Tesseract) await loadScript(VENDOR + 'tesseract.min.js');
    const w = await globalThis.Tesseract.createWorker('ara', 1 /* LSTM only */, {
      workerPath: VENDOR + 'worker.min.js',
      corePath: VENDOR + 'core/',
      langPath: VENDOR + 'lang',
      gzip: false,
      workerBlobURL: false, // a real worker URL inside /reader/ is served by the reader's service worker, so OCR works offline
      cacheMethod: 'none',
      logger: m => progress(m),
    });
    await w.setParameters({ preserve_interword_spaces: '1' });
    return w;
  };
  return {
    name: 'Tesseract (on device)',
    async recognize(canvas, onProgress = () => {}) {
      progress = onProgress;
      workerP = workerP || start();
      const w = await workerP;
      const { data } = await w.recognize(canvas);
      return { text: data.text || '', confidence: data.confidence };
    },
  };
}

/** Loads a File or Blob into an <img>, which applies the photo's EXIF rotation. */
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image this browser can open.')); };
    img.src = url;
  });
}

/** Otsu's threshold over a 256-bin histogram. */
function otsu(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; t = i; }
  }
  return t;
}

/**
 * Prepares a photo for OCR: scales it to a working size, turns it gray and makes it black
 * on white with Otsu's threshold. Dark-background photos are inverted.
 */
export async function preprocess(file, { binarize = true } = {}) {
  const img = await loadImage(file);
  const long = Math.max(img.naturalWidth, img.naturalHeight);
  const scale = long > 2400 ? 2400 / long : long < 1200 ? 1200 / long : 1;
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const id = ctx.getImageData(0, 0, c.width, c.height), d = id.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
    d[i] = d[i + 1] = d[i + 2] = g; hist[g]++;
  }
  if (binarize) {
    const t = otsu(hist, d.length / 4);
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] <= t) dark++;
    const invert = dark > d.length / 8; // more ink than paper: light text on a dark background
    for (let i = 0; i < d.length; i += 4) {
      let v = d[i] > t ? 255 : 0;
      if (invert) v = 255 - v;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

/** Reads the Arabic text in a photo. */
export async function recognize(file, { onProgress, binarize } = {}) {
  engine = engine || tesseractEngine();
  const canvas = await preprocess(file, { binarize });
  const r = await engine.recognize(canvas, onProgress);
  return { ...r, engine: engine.name };
}
