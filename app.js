'use strict';
/* Match Map — a matching puzzle game whose answers paint a hidden picture.
   No build step, no dependencies. Content lives in maps/*.json, images in images/. */

const STORE = 'wordmap.v1.';
const app = document.getElementById('app');
const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
const inkFor = c => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) > 150 ? '#1b1830' : '#fffaf0';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const IMG_RE = /\.(jpe?g|png|gif|webp|avif|svg)(\?.*)?$/i;
const AUD_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus)(\?.*)?$/i;
const VID_RE = /\.(mp4|m4v|mov|webm)(\?.*)?$/i;
const cssUrl = u => `url("${String(u).replace(/["\\]/g, '\\$&')}")`;
const hasMedia = q => !!(q.image || q.video || q.audio);
const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path class="w1" d="M16 9.5a3.5 3.5 0 0 1 0 5"/><path class="w2" d="M18.5 7a7 7 0 0 1 0 10"/></svg>';
// The picture part of a square: a still image, a muted looping video, or a speaker for a sound clip.
// "#t=0.1" makes iPhone/iPad show the first frame even when autoplay is blocked (Low Power Mode).
// Every video has a poster: a .jpg of its first frame next to it (clip.mp4 → clip.jpg). The poster is
// painted behind the video, so the square still shows the right picture if the video can't play.
const posterOf = src => String(src).replace(/\.(mp4|m4v|mov|webm)(\?.*)?$/i, '.jpg');
const VIDEO_ATTRS = 'muted loop playsinline webkit-playsinline autoplay preload="auto" disablepictureinpicture';
const mediaHTML = q => q.video
  ? `<span class="pimg pvid" style="background-image:${esc(cssUrl(posterOf(q.video)))}"><video src="${esc(q.video)}" poster="${esc(posterOf(q.video))}" ${VIDEO_ATTRS}></video></span>`
  : q.audio
    ? `<span class="pimg paud" data-src="${esc(q.audio)}" aria-label="Sound clip${q.num ? ' ' + q.num : ''}">${SPEAKER}</span>${q.num ? `<span class="anum">${q.num}</span>` : ''}`
    : `<span class="pimg" style="background-image:${esc(cssUrl(q.image))}"></span>`;
// What an unsolved square shows: text, or media (with an optional caption).
const promptHTML = q => hasMedia(q)
  ? `${mediaHTML(q)}${q.prompt ? `<span class="cap">${esc(q.prompt)}</span>` : ''}`
  : `<span class="txt prompt"><span>${esc(q.prompt)}</span></span>`;
// The enlarged view when you tap a prompt. Videos play here with sound and controls.
// An image pair may carry a third entry, a larger "full" picture shown only here.
const promptSheet = q => q.video
  ? `<video class="bigimg" src="${esc(q.video)}" poster="${esc(posterOf(q.video))}" loop playsinline webkit-playsinline controls preload="auto"></video>${q.prompt ? `<p>${esc(q.prompt)}</p>` : ''}`
  : q.image
    ? `<img class="bigimg" src="${esc(q.full || q.image)}" alt="">${q.prompt ? `<p>${esc(q.prompt)}</p>` : ''}`
    : `<p>${esc(q.prompt)}</p>`;

/* ---------------------------------------------------------------- sound clips */
// One clip plays at a time. Tapping a sound square (re)starts its clip from the beginning.
// Uses <audio> elements (not Web Audio), which iPhone/iPad treat as media playback.
const Clip = (() => {
  const pool = new Map();
  let cur = null, curSq = null;
  const get = src => {
    if (!pool.has(src)) { const a = new Audio(); a.preload = 'auto'; a.src = src; pool.set(src, a); }
    return pool.get(src);
  };
  const stop = () => {
    if (cur) { cur.pause(); try { cur.currentTime = 0; } catch {} }
    curSq?.classList.remove('playing');
    cur = curSq = null;
  };
  const play = (src, sq) => {
    stop();
    const a = get(src);
    cur = a; curSq = sq || null;
    curSq?.classList.add('playing');
    a.onended = () => { if (cur === a) stop(); };
    try { a.currentTime = 0; } catch {}
    const pr = a.play();
    if (pr) pr.catch(() => { if (cur === a) stop(); });
  };
  return { play, stop, preload: srcs => srcs.forEach(get) };
})();

/* ---------------------------------------------------------------- haptics */
const Haptics = (() => {
  let enabled = localStorage.getItem(STORE + 'haptics') !== 'off';
  const hasVibrate = typeof navigator.vibrate === 'function';
  // iPhone Safari has no Vibration API. Since iOS 18, toggling an
  // <input type="checkbox" switch> plays the system haptic tick, so we use that as a fallback.
  let iosLabel = null;
  if (!hasVibrate) {
    iosLabel = document.createElement('label');
    iosLabel.setAttribute('aria-hidden', 'true');
    iosLabel.style.cssText = 'position:fixed;left:-200px;top:0;width:1px;height:1px;opacity:0;overflow:hidden';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    iosLabel.appendChild(input);
    document.body.appendChild(iosLabel);
  }
  const tick = () => iosLabel && iosLabel.click();
  function play(pattern, iosTicks) {
    if (!enabled) return;
    if (hasVibrate) { try { navigator.vibrate(pattern); } catch (e) {} return; }
    for (let i = 0; i < iosTicks; i++) setTimeout(tick, i * 110);
  }
  return {
    get enabled() { return enabled; },
    set enabled(v) { enabled = v; localStorage.setItem(STORE + 'haptics', v ? 'on' : 'off'); },
    correct: () => play(28, 1),                                  // small: one match
    wrong:   () => play([40, 60, 40], 2),                        // a strike: double buzz
    fail:    () => play([300, 100, 300], 4),                     // out of strikes
    puzzle:  () => play([90, 70, 90, 70, 260], 3),               // large: puzzle grid done
    map:     () => play([120, 60, 120, 60, 120, 60, 500], 5),    // largest: whole Match Map
  };
})();

/* ---------------------------------------------------------------- data */
const cache = { index: null, pixels: {} };

async function loadJSON(url) {
  let r;
  try { r = await fetch(url, { cache: 'no-cache' }); }
  catch (e) {
    throw new Error(location.protocol === 'file:'
      ? 'Browsers block this page from loading its puzzles when it is opened as a file. Open it from GitHub Pages, or run a local server (see README).'
      : `Could not load ${url}`);
  }
  if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
  try { return await r.json(); }
  catch (e) { throw new Error(`${url} is not valid JSON: ${e.message}`); }
}

function normalizeMap(raw, file) {
  const errors = [];
  const id = file.replace(/\.json$/i, '').replace(/[^\w-]/g, '-');
  // puzzleSize is the default grid AND sets the shape of each block on the map.
  // A puzzle can override its grid with "size": the block stays the same, its pixels get bigger or smaller.
  const [pc, pr] = raw.puzzleSize || [4, 4];
  const [mc, mr] = raw.mapSize || [1, 1];
  const puzzles = (raw.puzzles || []).map((p, pi) => {
    const [c, r] = Array.isArray(p.size) && p.size.length === 2 ? p.size : [pc, pr];
    const N = c * r;
    const pairs = (p.pairs || []).map(x => {
      const q = Array.isArray(x) ? { prompt: x[0], answer: x[1], full: x[2] } : { prompt: x.prompt, answer: x.answer, image: x.image, audio: x.audio, video: x.video, full: x.full };
      // A prompt that's just a file path becomes a media prompt, by extension:
      // "images/prompts/cat.jpg" → image, ".mp4" → video, ".mp3" → sound clip.
      if (!hasMedia(q) && typeof q.prompt === 'string') {
        const t = q.prompt.trim();
        const kind = IMG_RE.test(t) ? 'image' : VID_RE.test(t) ? 'video' : AUD_RE.test(t) ? 'audio' : null;
        if (kind) { q[kind] = t; q.prompt = ''; }
      }
      q.prompt = q.prompt || '';
      return q;
    });
    const theme = p.theme || `Puzzle ${pi + 1}`;
    if (pairs.length !== N) errors.push(`Puzzle ${pi + 1} (“${theme}”) has ${pairs.length} pairs but a ${c}×${r} grid needs ${N}.`);
    pairs.forEach((q, i) => { if ((!q.prompt && !hasMedia(q)) || !q.answer) errors.push(`Puzzle ${pi + 1}, pair ${i + 1} is missing its prompt or answer.`); });
    return { theme, pairs, c, r, N };
  });
  if (puzzles.length !== mc * mr) errors.push(`There are ${puzzles.length} puzzles, but a ${mc}×${mr} map needs ${mc * mr}.`);
  if (!raw.image) errors.push('No "image" given.');
  return {
    id, file, errors, puzzles, pc, pr, mc, mr, W: mc * pc, H: mr * pr,
    title: raw.title || id,
    subtitle: raw.subtitle || '',
    image: raw.image,
    video: raw.video || '',            // optional: the reveal plays this; "image" should be its first frame
    videoSound: !!raw.videoSound,     // the video has sound worth hearing: show a Sound button
    palette: raw.palette ?? 8,
    background: raw.background || '#f6efe2',
    revealOriginal: raw.revealOriginal !== false,
    strikes: Math.max(0, raw.strikes ?? 3),
  };
}

async function getIndex() {
  if (cache.index) return cache.index;
  const idx = await loadJSON('maps/index.json');
  cache.index = await Promise.all((idx.maps || []).map(async file => {
    try { return normalizeMap(await loadJSON('maps/' + file), file); }
    catch (e) { return { file, error: e.message }; }
  }));
  return cache.index;
}
// True for the newest map, which lives on the home screen; older ones live in the archive.
async function isLatest(id) {
  const maps = await getIndex();
  const last = maps[maps.length - 1];
  return !last || last.id === id;
}
async function getMap(id) {
  const m = (await getIndex()).find(m => m.id === id);
  if (!m) throw new Error(`There is no Match Map called “${id}”.`);
  if (m.error) throw new Error(m.error);
  return m;
}

/* ---------------------------------------------------------------- pixelation
   The source image is centre-cropped to the map's shape, averaged down to one
   colour per prompt square, then optionally reduced to a small palette so it reads as pixel art. */
function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error(`Could not load the image “${src}”.`));
    i.src = src;
  });
}

// Scale a region of a canvas down to tw×th, halving first so the result is a fair average.
function downsample(src, sx, sy, sw, sh, tw, th) {
  let cur = document.createElement('canvas');
  cur.width = Math.max(1, Math.round(sw)); cur.height = Math.max(1, Math.round(sh));
  cur.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, cur.width, cur.height);
  while (cur.width / 2 >= tw && cur.height / 2 >= th) {
    const n = document.createElement('canvas');
    n.width = Math.round(cur.width / 2); n.height = Math.round(cur.height / 2);
    const g = n.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, n.width, n.height); cur = n;
  }
  const out = document.createElement('canvas'); out.width = tw; out.height = th;
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, tw, th);
  return out;
}

// Returns { px: [puzzleIndex][squareIndex] = [r,g,b] }. Each puzzle's block of the
// picture is sampled at that puzzle's own grid size, so a 2×2 paints 4 big pixels.
async function getPixels(map) {
  if (cache.pixels[map.id]) return cache.pixels[map.id];
  const img = await loadImage(map.image);
  const S = 4;
  const iw = img.naturalWidth, ih = img.naturalHeight, ar = map.W / map.H;
  let sw = iw, sh = ih;
  if (iw / ih > ar) sw = ih * ar; else sh = iw / ar;

  // Centre-crop to the map's shape, flatten onto the background, and shrink to a working size.
  const crop = document.createElement('canvas');
  crop.width = Math.max(1, Math.round(sw)); crop.height = Math.max(1, Math.round(sh));
  const cg = crop.getContext('2d');
  cg.fillStyle = map.background; cg.fillRect(0, 0, crop.width, crop.height);
  cg.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, crop.width, crop.height);
  const maxC = Math.max(...map.puzzles.map(p => p.c)), maxR = Math.max(...map.puzzles.map(p => p.r));
  const work = downsample(crop, 0, 0, crop.width, crop.height,
    Math.max(map.mc * maxC * S * 2, 1), Math.max(map.mr * maxR * S * 2, 1));

  const bw = work.width / map.mc, bh = work.height / map.mr;
  const flat = [], owner = [];
  map.puzzles.forEach((pz, pi) => {
    const bx = (pi % map.mc) * bw, by = Math.floor(pi / map.mc) * bh;
    const block = downsample(work, bx, by, bw, bh, pz.c * S, pz.r * S);
    const d = block.getContext('2d').getImageData(0, 0, block.width, block.height).data;
    for (let y = 0; y < pz.r; y++) for (let x = 0; x < pz.c; x++) {
      let r = 0, g = 0, b = 0;
      for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) {
        const k = ((y * S + yy) * block.width + (x * S + xx)) * 4;
        r += d[k]; g += d[k + 1]; b += d[k + 2];
      }
      flat.push([r / (S * S), g / (S * S), b / (S * S)]);
      owner.push(pi);
    }
  });
  const colours = (map.palette > 0 ? quantize(flat, map.palette) : flat).map(p => p.map(Math.round));
  const px = map.puzzles.map(() => []);
  colours.forEach((c, i) => px[owner[i]].push(c));
  return (cache.pixels[map.id] = { px });
}

function quantize(px, k) {
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const cents = [px[Math.floor(px.length / 2)].slice()];
  while (cents.length < k) { // farthest-point seeding keeps small accent colours alive
    let best = null, bd = 0;
    for (const p of px) { const dd = Math.min(...cents.map(c => dist(p, c))); if (dd > bd) { bd = dd; best = p; } }
    if (!best || bd < 30) break;
    cents.push(best.slice());
  }
  const near = p => { let bi = 0, bd = Infinity; cents.forEach((c, i) => { const dd = dist(p, c); if (dd < bd) { bd = dd; bi = i; } }); return bi; };
  let assign = px.map(near);
  for (let it = 0; it < 15; it++) {
    const sum = cents.map(() => [0, 0, 0, 0]);
    px.forEach((p, i) => { const s = sum[assign[i]]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; });
    sum.forEach((s, i) => { if (s[3]) cents[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
    const next = px.map(near);
    if (next.every((a, i) => a === assign[i])) break;
    assign = next;
  }
  return px.map((_, i) => cents[assign[i]].slice());
}

/* ---------------------------------------------------------------- progress */
const progress = {
  get(id) { try { return JSON.parse(localStorage.getItem(STORE + 'p.' + id)) || {}; } catch (e) { return {}; } },
  set(id, p) { localStorage.setItem(STORE + 'p.' + id, JSON.stringify(p)); },
  clear(id) { localStorage.removeItem(STORE + 'p.' + id); },
};
// Saved progress for a map, minus any grid whose size changed since it was saved
// (e.g. a puzzle swapped for a bigger one) — those start fresh instead of showing stale squares.
function progressFor(map) {
  const p = progress.get(map.id);
  let changed = false;
  map.puzzles.forEach((pz, pi) => {
    const raw = p[pi];
    if (!raw) return;
    const s = Array.isArray(raw) ? raw : (raw.s || []);
    if ((raw.l && raw.l.length !== pz.N) || s.some(i => i >= pz.N)) { delete p[pi]; changed = true; }
  });
  if (changed) progress.set(map.id, p);
  return p;
}
// A grid's saved state: s = solved positions, l = layout (position → pair index), k = strikes used.
// (Older saves stored just an array of solved positions.)
function gridState(map, p, pi) {
  const N = map.puzzles[pi].N, raw = p[pi], ident = [...Array(N).keys()];
  if (Array.isArray(raw)) return { s: raw.slice(), l: ident, k: 0 };
  return {
    s: (raw && raw.s) ? raw.s.slice() : [],
    l: (raw && raw.l && raw.l.length === N) ? raw.l.slice() : ident,
    k: (raw && raw.k) || 0,
    n: (raw && raw.n && raw.n.length === N) ? raw.n.slice() : null,   // the starting layout (numbers sound squares)
  };
}
const solvedIn = (p, pi) => new Set(Array.isArray(p[pi]) ? p[pi] : ((p[pi] && p[pi].s) || []));
const puzzleDone = (map, p, pi) => solvedIn(p, pi).size >= map.puzzles[pi].N;
const mapDone = (map, p) => map.puzzles.every((_, pi) => puzzleDone(map, p, pi));
const allSolved = map => Object.fromEntries(map.puzzles.map((pz, pi) => [pi, [...Array(pz.N).keys()]]));
const pixelOf = (map, pixels, pi, si) => pixels.px[pi][si];

/* ---------------------------------------------------------------- helpers */
function seededShuffle(arr, seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  const rand = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

// Shrink text until it fits its square; mark the square if it still overflows.
function fitText(sq, max, min = 9) {
  const box = sq.querySelector('.txt'), inner = box && box.firstElementChild;
  if (!inner) return;
  if (!max) max = Math.round(Math.min(24, Math.max(16, Math.min(sq.clientWidth, sq.clientHeight || sq.clientWidth) / 5.5)));  // bigger squares, bigger text
  sq.classList.remove('clipped');
  const over = () => inner.offsetHeight > box.clientHeight + 1 || inner.scrollWidth > box.clientWidth + 1;
  const set = v => { inner.style.fontSize = v + 'px'; };
  // Binary search in half-pixel steps: a handful of layouts per square instead of dozens.
  set(max);
  if (over()) {
    let lo = min * 2, hi = max * 2 - 1;          // in half-pixels; max itself is known to overflow
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; set(mid / 2); if (over()) hi = mid - 1; else lo = mid; }
    set(lo / 2);
  }
  sq.classList.toggle('clipped', over());
}

function showSheet(html) {
  const o = document.createElement('div');
  o.className = 'overlay';
  const media = html.includes('class="bigimg"');
  if (media) o.classList.add('media');
  o.innerHTML = `<div class="sheet${media ? ' media' : ''}">${html}<small>Tap anywhere to close</small></div>`;
  // Taps on a video's controls shouldn't close the sheet.
  o.addEventListener('click', e => { if (!e.target.closest('video')) o.remove(); });
  document.body.appendChild(o);
  // Start a video with sound inside the tap that opened it (iPhone/iPad only allow that);
  // if sound is refused, play muted rather than not at all.
  const v = o.querySelector('video');
  if (v) v.play()?.catch(() => { v.muted = true; v.play()?.catch(() => {}); });
}

let viewAbort = null;
function newView() {
  if (viewAbort) viewAbort.abort();
  viewAbort = new AbortController();
  document.querySelectorAll('.overlay, .ghost').forEach(n => n.remove());
  window.scrollTo(0, 0);
  Clip.stop();
  return viewAbort.signal;
}

function drawThumb(canvas, map, pixels, p) {
  const g = canvas.getContext('2d');
  const bw = canvas.width / map.mc, bh = canvas.height / map.mr;
  map.puzzles.forEach((pz, pi) => {
    const s = solvedIn(p, pi), bx = (pi % map.mc) * bw, by = Math.floor(pi / map.mc) * bh;
    for (let si = 0; si < pz.N; si++) {
      const x0 = Math.round(bx + (si % pz.c) * bw / pz.c), x1 = Math.round(bx + (si % pz.c + 1) * bw / pz.c);
      const y0 = Math.round(by + Math.floor(si / pz.c) * bh / pz.r), y1 = Math.round(by + (Math.floor(si / pz.c) + 1) * bh / pz.r);
      g.fillStyle = s.has(si) ? rgb(pixelOf(map, pixels, pi, si)) : '#282c54';
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  });
}

/* ---------------------------------------------------------------- router */
async function route() { await routeView(); addFullscreenButton(); }
async function routeView() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  try {
    if (parts[0] === 'm' && parts[1] && parts[2] === 'p') return await puzzleView(parts[1], parseInt(parts[3], 10));
    if (parts[0] === 'm' && parts[1]) return await mapView(parts[1]);
    if (parts[0] === 'peek' && parts[1]) return await mapView(parts[1], { peek: true });
    if (parts[0] === 'archive') return await homeView({ archive: true });
    return await homeView();
  } catch (e) {
    newView();
    app.innerHTML = `<main><div class="err"><b>Something's off</b>${esc(e.message)}<p><a href="#/">Back home</a></p></div></main>`;
    console.error(e);
  }
}
window.addEventListener('hashchange', route);

// Full screen toggle (hides the browser's address bar). Not offered where the browser can't do it (iPhone Safari).
const FS_ICON = {
  on: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
};
const repaintFs = () => document.querySelectorAll('.fsbtn').forEach(b => b.paint && b.paint());
document.addEventListener('fullscreenchange', repaintFs);
document.addEventListener('webkitfullscreenchange', repaintFs);
function addFullscreenButton() {
  const root = document.documentElement;
  if (!(document.fullscreenEnabled || document.webkitFullscreenEnabled)) return;
  const head = app.querySelector('header.bar, header.top');
  if (!head || head.querySelector('.fsbtn')) return;
  const b = document.createElement('button');
  b.className = 'fsbtn';
  const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const paint = () => { const on = isFs(); b.innerHTML = on ? FS_ICON.off : FS_ICON.on; b.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen'); };
  b.addEventListener('click', async () => {
    try {
      if (isFs()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen());
    } catch (e) { console.warn(e); }
  });
  b.paint = paint;
  paint();
  const hap = head.querySelector('#hap, #reset');
  hap ? head.insertBefore(b, hap) : head.appendChild(b);
}

/* ---------------------------------------------------------------- video upkeep
   iPhone/iPad Safari is fussy about looping videos added after the page loads: it wants the
   muted *property* set (not just the attribute) and an explicit play() call. Every looping
   square video gets that as soon as it appears. If a video can't load, its square keeps its
   poster and gets a small warning mark, so a broken file is easy to spot. */
function kickVideo(v) {
  if (v.dataset.kicked) return;
  v.dataset.kicked = '1';
  v.addEventListener('error', () => {
    const code = v.error ? v.error.code : '?';
    console.warn('Video failed', v.currentSrc || v.getAttribute('src'), 'code', code);
    const sq = v.closest('.sq');
    if (sq) { sq.setAttribute('data-verr', code); v.style.visibility = 'hidden'; }   // its poster shows through
  });
  if (!v.hasAttribute('autoplay')) return;   // the map reveal and the enlarged view start themselves
  v.muted = true; v.defaultMuted = true;
  const go = () => { const p = v.play(); if (p) p.catch(() => {}); };
  go();
  v.addEventListener('loadeddata', go, { once: true });
}
new MutationObserver(muts => {
  for (const m of muts) for (const n of m.addedNodes) {
    if (n.nodeType !== 1) continue;
    if (n.tagName === 'VIDEO') kickVideo(n);
    else n.querySelectorAll?.('video').forEach(kickVideo);
  }
}).observe(document.body, { childList: true, subtree: true });
// Looping videos pause when the app goes to the background; start them again on return.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible')
    document.querySelectorAll('.sq video[autoplay]').forEach(v => { const p = v.play(); if (p) p.catch(() => {}); });
});
route();

/* ---------------------------------------------------------------- home
   The home screen shows only the newest map (the last entry in maps/index.json) as
   "Today's puzzle". Every earlier map lives on the Archive screen, newest first. */
async function homeView({ archive = false } = {}) {
  const maps = await getIndex();
  newView();
  const card = (m, big) => {
    if (m.error) return `<li class="card bad"><b>${esc(m.file)}</b><p>${esc(m.error)}</p></li>`;
    const p = progressFor(m);
    const done = m.puzzles.filter((_, i) => puzzleDone(m, p, i)).length;
    const status = done === m.puzzles.length ? 'Complete' : `${done} of ${m.puzzles.length} puzzles`;
    const px = big ? 24 : 12;
    return `<li><a class="card${big ? ' today' : ''}" href="#/m/${encodeURIComponent(m.id)}">
      <canvas class="thumb" data-id="${esc(m.id)}" width="${m.W * px}" height="${m.H * px}"></canvas>
      <div><h2>${esc(m.title)}</h2><p>${esc(status)}${m.subtitle ? ' · ' + esc(m.subtitle) : ''}</p>
      ${m.errors.length ? `<p class="warn">${m.errors.length} problem${m.errors.length > 1 ? 's' : ''} in this map</p>` : ''}</div></a></li>`;
  };
  const latest = maps[maps.length - 1];
  const older = maps.slice(0, -1).reverse();
  const shown = archive ? older : (latest ? [latest] : []);
  app.innerHTML = archive ? `<main>
    <header class="bar"><a class="back" href="#/" aria-label="Back">‹</a>
      <div class="ttl"><h2>Archive</h2><small>${older.length} earlier map${older.length === 1 ? '' : 's'}</small></div></header>
    <ul class="cards">${older.map(m => card(m, false)).join('')}</ul>
  </main>` : `<main>
    <header class="top"><h1 class="logo">Match<span>Map</span></h1>
      <button class="chip" id="hap"></button></header>
    ${latest ? `<section class="todaybox"><h3>Today's puzzle</h3><ul class="cards">${card(latest, true)}</ul></section>` : ''}
    ${older.length ? `<a class="btn archive" href="#/archive">Archive <small>${older.length}</small></a>` : ''}
    <p class="hint">Match each answer to its prompt. Every match paints one pixel of a hidden picture.</p>
  </main>`;
  const hap = $('#hap');
  if (hap) {
    const label = () => { hap.textContent = `Haptics ${Haptics.enabled ? 'on' : 'off'}`; };
    label();
    hap.addEventListener('click', () => { Haptics.enabled = !Haptics.enabled; label(); Haptics.correct(); });
  }
  for (const m of shown) {
    if (m.error) continue;
    const cv = app.querySelector(`canvas[data-id="${CSS.escape(m.id)}"]`);
    getPixels(m).then(px => drawThumb(cv, m, px, progressFor(m))).catch(() => {});
  }
}

/* ---------------------------------------------------------------- match map */
async function mapView(id, { peek = false } = {}) {
  const map = await getMap(id);
  const pixels = await getPixels(map);
  const signal = newView();
  const p = peek ? allSolved(map) : progressFor(map);
  const done = map.puzzles.filter((_, i) => puzzleDone(map, p, i)).length;
  const complete = done === map.puzzles.length;

  const sector = (pz, pi) => {
    const N = pz.N, s = solvedIn(p, pi), isDone = s.size >= N;
    let cells = '';
    for (let si = 0; si < N; si++) cells += s.has(si) ? `<i style="background:${rgb(pixelOf(map, pixels, pi, si))}"></i>` : '<i></i>';
    const tag = peek ? 'div' : 'a';
    const href = peek ? '' : ` href="#/m/${encodeURIComponent(id)}/p/${pi}"`;
    const lbl = isDone ? '' : `<span class="lbl"><b>${esc(pz.theme)}</b><small>${s.size}/${N}</small></span>`;
    return `<${tag} class="sector${isDone ? ' done' : ''}"${href} data-pi="${pi}"><span class="cells" style="--c:${pz.c};--r:${pz.r}">${cells}</span>${lbl}</${tag}>`;
  };

  app.innerHTML = `<main>
    <header class="bar"><a class="back" href="${await isLatest(id) ? '#/' : '#/archive'}" aria-label="Back">‹</a>
      <div class="ttl"><h2>${esc(map.title)}</h2><small>${peek ? 'Peek mode · progress untouched' : `${done} of ${map.puzzles.length} puzzles`}</small></div>
      ${peek ? '' : '<button class="chip" id="reset">Reset</button>'}</header>
    ${map.errors.length ? `<div class="warnbox"><b>This map needs fixing:</b><ul>${map.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
    <div class="mapwrap"><div class="map" style="--mc:${map.mc};--mr:${map.mr};--pc:${map.pc};--pr:${map.pr}">
      ${map.puzzles.map(sector).join('')}
      ${!map.revealOriginal ? '' : map.video
        ? `<video class="orig" src="${esc(map.video)}" poster="${esc(map.image)}" muted loop playsinline webkit-playsinline preload="${complete ? 'auto' : 'none'}" disablepictureinpicture></video>`
        : `<img class="orig" src="${esc(map.image)}" alt="">`}
    </div></div>
    <div class="mapfoot" id="foot">${complete ? '' : 'Tap a section to solve it. Finish them all to reveal the picture.'}</div>
  </main>`;

  const mapEl = $('.map'), wrap = $('.mapwrap'), foot = $('#foot');
  // Show or hide the original. A video reveal fades in on its first frame (which the pixels
  // were taken from), then comes to life once the fade has finished.
  const vid = mapEl.querySelector('video.orig');
  let vt;
  const showPic = (on, delay = 0) => {
    mapEl.classList.toggle('picture', on);
    if (!vid) return;
    clearTimeout(vt);
    if (on) vt = setTimeout(() => { if (!signal.aborted) vid.play()?.catch(() => {}); }, delay);
    else { vid.pause(); try { vid.currentTime = 0; } catch {} }
  };
  signal.addEventListener('abort', () => { clearTimeout(vt); vid?.pause(); });
  $('#reset')?.addEventListener('click', () => {
    if (confirm(`Reset all progress on “${map.title}”?`)) { progress.clear(id); route(); }
  }, { signal });

  const from = peek ? null : sessionStorage.getItem('wm.zoomFrom');
  sessionStorage.removeItem('wm.zoomFrom');
  const failed = sessionStorage.getItem('wm.failed');
  sessionStorage.removeItem('wm.failed');
  if (failed !== null) mapEl.querySelector(`[data-pi="${+failed}"]`)?.classList.add('struck');
  if (from !== null) await zoomOut(mapEl, +from);
  if (signal.aborted || !complete) return;

  if (from !== null) {               // just placed the last piece: the big reveal
    Haptics.map();
    await sleep(200);
    wrap.classList.add('merge'); mapEl.classList.add('merge');
    await sleep(1400);
    if (signal.aborted) return;
    if (map.revealOriginal) showPic(true, 2400);
  } else {
    wrap.classList.add('merge', 'instant'); mapEl.classList.add('merge', 'instant');
    if (map.revealOriginal) showPic(true, 400);
    requestAnimationFrame(() => requestAnimationFrame(() => { wrap.classList.remove('instant'); mapEl.classList.remove('instant'); }));
  }
  foot.innerHTML = `<h3>${peek ? 'The finished picture' : 'Match Map complete'}</h3>` + (map.revealOriginal
    ? `<div class="seg"><button data-v="px">Pixels</button><button data-v="pic" class="on">${vid ? 'Video' : 'Picture'}</button></div>` +
      (vid && map.videoSound ? ` <button class="chip" id="snd">Sound off</button>` : '') : '');
  foot.querySelector('#snd')?.addEventListener('click', e => {
    vid.muted = !vid.muted;
    if (!vid.muted && mapEl.classList.contains('picture')) vid.play()?.catch(() => {});
    e.currentTarget.textContent = vid.muted ? 'Sound off' : 'Sound on';
  }, { signal });
  foot.querySelector('.seg')?.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    showPic(b.dataset.v === 'pic', 1200);
    foot.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b));
  }, { signal });
}

async function zoomOut(mapEl, pi) {
  const sec = mapEl.querySelector(`[data-pi="${pi}"]`);
  if (!sec) return;
  const m = mapEl.getBoundingClientRect(), r = sec.getBoundingClientRect();
  const s = m.width / r.width;
  mapEl.style.transformOrigin = '0 0';
  mapEl.style.transition = 'none';
  mapEl.style.transform = `translate(${-(r.left - m.left) * s}px, ${-(r.top - m.top) * s}px) scale(${s})`;
  sec.classList.add('fresh');
  mapEl.getBoundingClientRect();
  await sleep(350);
  mapEl.style.transition = 'transform 1.2s cubic-bezier(.2,.7,.1,1)';
  mapEl.style.transform = '';
  await sleep(1250);
  mapEl.style.transition = '';
}

/* ---------------------------------------------------------------- puzzle */
async function puzzleView(id, pi) {
  const map = await getMap(id);
  const pz = map.puzzles[pi];
  if (!pz) throw new Error(`Puzzle ${pi + 1} doesn't exist in “${map.title}”.`);
  const pixels = await getPixels(map);
  const signal = newView();
  const p = progressFor(map);
  const N = pz.N;
  const fresh = !p[pi];           // never opened, or reset after a strike-out
  const st = gridState(map, p, pi);
  const solved = new Set(st.s);   // solved *positions* — a position is always the same pixel
  const layout = fresh            // which pair's prompt sits at each position (changes on shuffle)
    ? seededShuffle(st.l, String(Math.random()))
    : st.l;
  let strikes = st.k;
  const maxStrikes = map.strikes;
  let locked = false;
  const pairAt = pos => pz.pairs[layout[pos]];
  // Sound squares all look alike, so each gets a number: 1, 2, 3… in reading order of the grid as it
  // first appeared. The number belongs to the clip, so it moves with it when the grid is shuffled.
  const startLayout = st.n || layout.slice();
  let clipCount = 0;
  startLayout.forEach(j => { const q = pz.pairs[j]; q.num = q.audio ? ++clipCount : 0; });
  const save = () => { p[pi] = { s: [...solved], l: layout, k: strikes, n: startLayout }; progress.set(id, p); };
  if (fresh) save();              // keep this starting order until the grid is solved or reset
  const openPairs = [...Array(N).keys()].filter(pos => !solved.has(pos)).map(pos => layout[pos]);
  const order = seededShuffle(openPairs, `${id}:${pi}`);
  const hasSound = pz.pairs.some(q => q.audio);
  Clip.preload(pz.pairs.filter(q => q.audio).map(q => q.audio));

  app.innerHTML = `<main class="play">
    <header class="bar"><a class="back" href="#/m/${encodeURIComponent(id)}" aria-label="Back to map">‹</a>
      <div class="ttl"><h2>${esc(pz.theme)}</h2><small id="count"></small></div></header>
    <div class="boardwrap"><div class="board${pz.pairs.some(hasMedia) ? '' : ' txtonly'}" style="--cols:${pz.c};--rows:${pz.r}">
      ${[...Array(N).keys()].map(pos => `<button class="sq${hasMedia(pairAt(pos)) ? ' hasimg' : ''}" data-i="${pos}">${promptHTML(pairAt(pos))}</button>`).join('')}
    </div></div>
    <div class="tools" id="tools">
      ${maxStrikes ? `<div class="strikes" id="strikes"></div>` : '<span></span>'}
      <button class="chip" id="shuffle"><span aria-hidden="true">⤨</span> Shuffle</button>
    </div>
    <div class="tray" id="tray">${order.map(j =>
      `<button class="tile" data-a="${esc(pz.pairs[j].answer)}">${esc(pz.pairs[j].answer)}</button>`).join('')}
      <p class="trayhint">Drag an answer onto its prompt, or tap one then tap the square. Tap a prompt to ${hasSound ? 'hear it or ' : ''}see it in full; tap a match to flip it back.</p></div>
    <div class="donebar" id="donebar" hidden></div>
  </main>`;

  const board = $('.board'), tray = $('#tray'), count = $('#count'), donebar = $('#donebar');
  const tools = $('#tools'), strikesEl = $('#strikes'), shuffleBtn = $('#shuffle');
  const squares = [...board.querySelectorAll('.sq')];
  const updateCount = () => {
    count.textContent = `Puzzle ${pi + 1} of ${map.puzzles.length} · ${solved.size}/${N} matched`;
    shuffleBtn.disabled = N - solved.size < 2;
  };
  const renderStrikes = (bump) => {
    if (!strikesEl) return;
    const left = maxStrikes - strikes;
    strikesEl.setAttribute('aria-label', `${left} ${left === 1 ? 'strike' : 'strikes'} left`);
    strikesEl.innerHTML = `<span class="slbl">Strikes</span>` + [...Array(maxStrikes).keys()]
      .map(i => `<i class="${i < strikes ? 'used' : ''}${bump && i === strikes - 1 ? ' bump' : ''}"></i>`).join('');
  };
  const fill = i => {
    const sq = squares[i], c = pixelOf(map, pixels, pi, i);
    sq.classList.add('solved');
    sq.classList.remove('hasimg');
    sq.style.setProperty('--c', rgb(c));
    sq.style.setProperty('--ci', inkFor(c));
    sq.innerHTML = `<span class="txt"><span>${esc(pairAt(i).answer)}</span></span>`;
    fitText(sq, 15, 7);
  };
  const fitAll = () => squares.forEach(sq => sq.classList.contains('solved') ? fitText(sq, 15, 7) : fitText(sq));

  // Tap a matched square to flip it between its answer and its prompt (works on finished grids too).
  board.addEventListener('click', e => {
    const sq = e.target.closest('.sq.solved');
    if (!sq || sq.classList.contains('flip')) return;
    const i = +sq.dataset.i, toPrompt = !sq.classList.contains('showp');
    sq.classList.add('flip');
    setTimeout(() => {
      sq.classList.toggle('showp', toPrompt);
      const q = pairAt(i), done = board.classList.contains('complete');
      if (toPrompt && hasMedia(q)) {
        // Media prompt: show it, labelled with the answer on a finished grid. Sound clips replay.
        sq.innerHTML = mediaHTML(q) + `<span class="cap">${esc(done ? q.answer : (q.prompt || q.answer))}</span>`;
        if (q.audio) Clip.play(q.audio, sq);
      } else if (toPrompt && done) {
        // Finished grid: answers are hidden under the picture, so show both.
        sq.innerHTML = `<span class="txt"><span>${esc(q.prompt)}<b class="ans">${esc(q.answer)}</b></span></span>`;
      } else {
        if (q.audio) Clip.stop();
        sq.innerHTML = `<span class="txt"><span>${esc(toPrompt ? q.prompt : q.answer)}</span></span>`;
      }
      fitText(sq, 15, 7);
    }, 170);
    setTimeout(() => sq.classList.remove('flip'), 360);
  }, { signal });
  solved.forEach(fill);
  updateCount();
  renderStrikes(false);
  requestAnimationFrame(fitAll);
  document.fonts?.ready.then(fitAll);
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(fitAll, 120); }, { signal });

  const showDone = (last) => {
    tray.hidden = true;
    tools.hidden = true;
    donebar.hidden = false;
    donebar.innerHTML = last
      ? `<p>That was the last piece.</p><a class="btn" href="#/m/${encodeURIComponent(id)}">Reveal the Match Map</a>`
      : `<p>Puzzle complete!</p><a class="btn" href="#/m/${encodeURIComponent(id)}">Back to the map</a>`;
    donebar.insertAdjacentHTML('beforeend', '<small class="donehint">Tap any square to see its prompt.</small>');
  };
  if (solved.size >= N) { board.classList.add('complete'); showDone(false); return; }

  /* --- selecting (tap) --- */
  let selected = null;
  const setSelected = tile => {
    selected?.classList.remove('sel');
    selected = tile;
    selected?.classList.add('sel');
    board.classList.toggle('placing', !!selected);
  };

  /* --- matching --- */
  function attempt(tile, sq, ghost) {
    if (locked) { if (ghost) flyHome(ghost, tile); return false; }
    const i = +sq.dataset.i;
    if (norm(tile.dataset.a) !== norm(pairAt(i).answer)) {
      sq.classList.remove('shake'); void sq.offsetWidth; sq.classList.add('shake');
      if (ghost) flyHome(ghost, tile);
      if (selected) setSelected(null);
      if (maxStrikes) {
        strikes++;
        save();
        renderStrikes(true);
        if (strikes >= maxStrikes) { strikeOut(); return false; }
      }
      Haptics.wrong();
      return false;
    }
    solved.add(i);
    save();
    ghost?.remove();
    if (selected === tile) setSelected(null);
    tile.remove();
    fill(i);
    squares[i].classList.add('pop');
    updateCount();
    if (solved.size >= N) {
      Haptics.puzzle();  // fired inside the touch event so iPhone allows it
      finish();
    } else Haptics.correct();
    return true;
  }

  async function finish() {
    const last = mapDone(map, p);
    sessionStorage.setItem('wm.zoomFrom', String(pi));
    await sleep(380);
    board.classList.add('complete');
    await sleep(900);
    if (!signal.aborted) showDone(last);
  }

  /* --- three strikes: this grid starts over, back to the map --- */
  async function strikeOut() {
    locked = true;
    Haptics.fail();  // inside the touch event, like the other haptics
    if (selected) setSelected(null);
    delete p[pi];
    progress.set(id, p);
    sessionStorage.removeItem('wm.zoomFrom');
    sessionStorage.setItem('wm.failed', String(pi));
    board.classList.add('failed');
    await sleep(450);
    if (signal.aborted) return;
    const o = document.createElement('div');
    o.className = 'overlay';
    o.innerHTML = `<div class="sheet out"><h3>Three strikes</h3><p>“${esc(pz.theme)}” starts over from scratch.</p></div>`;
    document.body.appendChild(o);
    await sleep(2000);
    if (!signal.aborted) location.hash = `#/m/${encodeURIComponent(id)}`;
  }

  /* --- shuffle the prompts still unsolved; solved squares stay put (they're pixels) --- */
  shuffleBtn.addEventListener('click', () => {
    if (locked) return;
    const open = [...Array(N).keys()].filter(pos => !solved.has(pos));
    if (open.length < 2) return;
    const before = open.map(pos => layout[pos]);
    let after = before;
    for (let t = 0; t < 12 && after.every((v, k) => v === before[k]); t++) after = seededShuffle(before, String(Math.random()));
    open.forEach((pos, k) => { layout[pos] = after[k]; });
    save();
    open.forEach((pos, k) => {
      const sq = squares[pos], delay = k * 22;
      sq.classList.remove('flip'); void sq.offsetWidth;
      sq.style.animationDelay = delay + 'ms';
      sq.classList.add('flip');
      setTimeout(() => {
        sq.innerHTML = promptHTML(pairAt(pos));
        sq.classList.toggle('hasimg', hasMedia(pairAt(pos)));
        fitText(sq);
      }, 170 + delay);
      setTimeout(() => { sq.classList.remove('flip'); sq.style.animationDelay = ''; }, 380 + delay);
    });
  }, { signal });

  board.addEventListener('click', e => {
    const sq = e.target.closest('.sq');
    if (locked || !sq || sq.classList.contains('solved')) return;
    const q = pairAt(+sq.dataset.i);
    if (selected) attempt(selected, sq, null);
    else if (q.audio) Clip.play(q.audio, sq);   // sound clips play in place; tap again to replay
    else showSheet(promptSheet(q));
  }, { signal });

  /* --- dragging --- */
  let drag = null;
  tray.addEventListener('pointerdown', e => {
    const tile = e.target.closest('.tile');
    if (locked || !tile || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { tile, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, over: null };
  }, { signal });

  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
      drag.moved = true;
      if (selected) setSelected(null);
      const r = drag.tile.getBoundingClientRect();
      drag.w = r.width; drag.h = r.height;
      drag.lift = e.pointerType === 'mouse' ? 0 : r.height / 2 + 26;  // keep it above the finger
      drag.ghost = drag.tile.cloneNode(true);
      drag.ghost.classList.add('ghost');
      drag.ghost.style.width = r.width + 'px';
      document.body.appendChild(drag.ghost);
      drag.tile.classList.add('lifted');
    }
    e.preventDefault();
    const x = e.clientX, y = e.clientY - drag.lift;
    drag.ghost.style.transform = `translate(${x - drag.w / 2}px, ${y - drag.h / 2}px) scale(1.08)`;
    const hit = document.elementFromPoint(x, y)?.closest('.sq:not(.solved)') || null;
    if (hit !== drag.over) { drag.over?.classList.remove('over'); hit?.classList.add('over'); drag.over = hit; }
  }, { signal, passive: false });

  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    d.over?.classList.remove('over');
    if (!d.moved) { if (e.type === 'pointerup') setSelected(selected === d.tile ? null : d.tile); return; }
    if (e.type === 'pointerup' && d.over) { if (attempt(d.tile, d.over, d.ghost)) return; }
    else flyHome(d.ghost, d.tile);
  };
  window.addEventListener('pointerup', end, { signal });
  window.addEventListener('pointercancel', end, { signal });
}

function flyHome(ghost, tile) {
  const r = tile.getBoundingClientRect();
  ghost.classList.add('home');
  ghost.style.transform = `translate(${r.left}px, ${r.top}px) scale(1)`;
  setTimeout(() => { ghost.remove(); tile.classList.remove('lifted'); }, 230);
}
