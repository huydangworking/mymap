(() => {
'use strict';
const $ = id => document.getElementById(id);
const gid = () => 'n_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const PAL = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#65a30d'];
const cv = $('cv'), ctx = cv.getContext('2d'), inp = $('inline-input');
const dTa = $('d-text'), sInp = $('search-input');

let tree, notes = [], selId = null, selSt = null, editing = null, hoverId = null;
let focusMode = false, matches = [], mIdx = -1, clip = null, dirty = true, ver = 0, quick = null;
let S = { theme: 'auto', colorful: true }, T = {}, tf = { x: 120, y: 300, s: 1 }, dpr = 1, rafOn = false;
const idx = new Map();

/* ---------- Tiện ích ---------- */
let toastT;
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2800); }
const setStatus = m => { $('status').textContent = m; };
function rr() { if (rafOn) return; rafOn = true; requestAnimationFrame(() => { rafOn = false; render(); }); }
const N = id => { if (dirty) layout(); return idx.get(id); };
const isUnder = (n, anc) => { for (; n; n = n._p) if (n === anc) return true; return false; };

/* ---------- Dữ liệu: dữ liệu sạch, tách khỏi layout (khóa bắt đầu bằng "_") ---------- */
const ser = () => JSON.stringify({ v: 2, tree, notes }, (k, v) => (k[0] === '_' ? undefined : v));
function clean(n, seen, fresh) {
  const o = { id: (!fresh && typeof n.id === 'string' && n.id && !seen.has(n.id)) ? n.id : gid(),
    title: String(n.title ?? ''), note: String(n.note ?? ''), collapsed: !!n.collapsed, children: [] };
  seen.add(o.id);
  if (Array.isArray(n.children)) for (const c of n.children) if (c && typeof c === 'object') o.children.push(clean(c, seen, fresh));
  return o;
}
function parseState(str) {
  const p = JSON.parse(str);
  const t = (p && (p.tree || p.treeData)) || (p && typeof p.title === 'string' ? p : null);
  if (!t || typeof t !== 'object') throw new Error('bad');
  const seen = new Set();
  const nt = clean(t, seen);
  const raw = (p && (p.notes || p.floatingNotes)) || [];
  const nn = (Array.isArray(raw) ? raw : []).filter(s => s && typeof s === 'object').map(s => ({
    id: typeof s.id === 'string' && !seen.has(s.id) ? s.id : gid(), text: String(s.text ?? ''),
    x: +s.x || 0, y: +s.y || 0, width: Math.max(60, +s.width || 120), height: Math.max(40, +s.height || 60) }));
  nn.forEach(s => seen.add(s.id));
  return { tree: nt, notes: nn };
}
const blank = () => ({ id: gid(), title: 'Central Topic', note: '', collapsed: false, children: [] });

/* ---------- Lịch sử (commit SAU khi thay đổi, nên không bao giờ lệch một bước) ---------- */
let cur = '', undoS = [], redoS = [], histSize = 0;
function commit() {
  const s = ser(); if (s === cur) return;
  undoS.push(cur); histSize += cur.length; cur = s; redoS.length = 0;
  while (undoS.length > 200 || histSize > 60e6) histSize -= undoS.shift().length;
  scheduleSave();
}
function applyState(s) {
  const p = parseState(s); tree = p.tree; notes = p.notes; dirty = true; layout();
  if (!idx.has(selId) && !notes.some(n => n.id === selSt)) { selId = tree.id; selSt = null; }
  matches = []; mIdx = -1; scheduleSave(); rr();
}
function undo() { if (editing) return; if (!undoS.length) return; redoS.push(cur); cur = undoS.pop(); histSize -= cur.length; applyState(cur); }
function redo() { if (editing) return; if (!redoS.length) return; undoS.push(cur); histSize += cur.length; cur = redoS.pop(); applyState(cur); }

/* ---------- Lưu trữ: IndexedDB, debounce, không chặn giao diện ---------- */
const DB = {
  open() { return this.p || (this.p = new Promise((res, rej) => { const r = indexedDB.open('mymap', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); },
  async get(k) { const d = await this.open(); return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
  async set(k, v) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); }); }
};
let saveT = 0, pending = false;
function scheduleSave() { pending = true; setStatus('Chưa lưu…'); clearTimeout(saveT); saveT = setTimeout(flush, 700); }
async function flush() {
  clearTimeout(saveT); if (!pending) return; pending = false;
  try { await DB.set('state', cur); setStatus('Đã lưu ' + new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })); }
  catch (e) { pending = true; setStatus('⚠ Lưu tự động thất bại'); toast('Không lưu được vào trình duyệt — hãy dùng Menu → Lưu (.json)'); }
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/* ---------- Layout (trái → phải) ---------- */
const FONT = r => `${r ? 700 : 500} ${r ? 20 : 15}px "Segoe UI",system-ui,-apple-system,Roboto,sans-serif`;
const mctx = document.createElement('canvas').getContext('2d'), tcache = new Map();
function tw(t, r) {
  const k = (r ? 'R' : 'N') + t; let w = tcache.get(k);
  if (w === undefined) { mctx.font = FONT(r); w = Math.ceil(mctx.measureText(t || ' ').width); if (tcache.size > 5000) tcache.clear(); tcache.set(k, w); }
  return w;
}
const GX = 72, GY = 20, PX = 8;
function indexAll(n, p, d, ci) {
  n._p = p; n._d = d; n._ci = ci; idx.set(n.id, n);
  n.children.forEach((c, i) => indexAll(c, n, d + 1, d === 0 ? i : ci));
}
function metrics(n) {
  const r = n._d === 0, L = n.title.split('\n'); let m = 0;
  for (const l of L) m = Math.max(m, tw(l, r));
  n._l = L; n._hn = n.note.trim() !== '';
  n._w = m + (r ? 24 : PX * 2) + (n._hn ? 18 : 0); n._lh = r ? 26 : 20; n._h = L.length * n._lh + (r ? 12 : 4);
  let s = 0;
  if (n.children.length && !n.collapsed) { for (const c of n.children) { metrics(c); s += c._th; } s += (n.children.length - 1) * GY; }
  n._th = Math.max(n._h, s);
}
function place(n, x, y) {
  n._x = x; n._y = y + (n._th - n._h) / 2; n._sy = y;
  if (n.children.length && !n.collapsed) { let cy = y; const nx = x + n._w + GX; for (const c of n.children) { place(c, nx, cy); cy += c._th + GY; } }
}
function layout() { idx.clear(); indexAll(tree, null, 0, 0); metrics(tree); place(tree, 0, 0); dirty = false; ver++; }

/* ---------- Giao diện / chủ đề ---------- */
function readTheme() {
  const d = document.documentElement;
  d.dataset.theme = S.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : S.theme;
  const g = getComputedStyle(d), v = n => g.getPropertyValue(n).trim();
  T = { bg: v('--bg'), ink: v('--ink'), line: v('--line'), sub: v('--sub'), accent: v('--accent'), card: v('--card'), sticky: v('--sticky'), hl: v('--hl'), border: v('--border') };
  rr();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (S.theme === 'auto') readTheme(); });
const colorOf = n => (S.colorful && n._d >= 1 ? PAL[n._ci % PAL.length] : T.line);

/* ---------- Focus set (cache theo phiên bản layout) ---------- */
let fsKey = '', fsVal = null;
function focusSet() {
  if (!focusMode || !selId) return null;
  const k = selId + '|' + ver; if (k === fsKey) return fsVal;
  fsKey = k; const n = idx.get(selId); if (!n) return (fsVal = null);
  const s = new Set(); for (let p = n; p; p = p._p) s.add(p.id);
  (function add(x) { s.add(x.id); x.children.forEach(add); })(n);
  return (fsVal = s);
}

/* ---------- Vẽ ---------- */
const rectP = (x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); };
const collBtn = n => n.children.length ? { x: n._x + n._w + 12, y: n._d === 0 ? n._y + n._h / 2 : n._y + n._h, r: 8 } : null;
let drag = null, sd = null, pan = null, mouse = { x: 0, y: 0 };

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr); rr();
}
function render() {
  if (!tree) return; if (dirty) layout();
  const W = cv.width / dpr, H = cv.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  ctx.translate(tf.x, tf.y); ctx.scale(tf.s, tf.s);
  const vl = -tf.x / tf.s - 100, vt = -tf.y / tf.s - 100, vr = (W - tf.x) / tf.s + 100, vb = (H - tf.y) / tf.s + 100;
  const fs = focusSet(), lod = tf.s < 0.4;
  $('zoom-label').textContent = Math.round(tf.s * 100) + '%';

  // 1) Đường cong: cắt vùng nhìn thấy, gom theo màu thành một path để stroke một lần
  const B = new Map();
  (function walk(n) {
    if (n._sy + n._th < vt || n._sy > vb || n._x > vr) return;
    if (n.children.length && !n.collapsed) {
      const sx = n._x + n._w, sy = n._d === 0 ? n._y + n._h / 2 : n._y + n._h;
      for (const c of n.children) {
        const ex = c._x, ey = c._y + c._h;
        if (!(ex < vl || sx > vr || Math.max(sy, ey) < vt || Math.min(sy, ey) > vb)) {
          const inF = !fs || (fs.has(n.id) && fs.has(c.id)), col = colorOf(c), k = col + (inF ? 'n' : 'd');
          let b = B.get(k); if (!b) { b = { col, inF, p: new Path2D() }; B.set(k, b); }
          const dx = (ex - sx) * 0.45; b.p.moveTo(sx, sy); b.p.bezierCurveTo(sx + dx, sy, ex - dx, ey, ex, ey);
        }
        walk(c);
      }
    }
  })(tree);
  ctx.lineCap = 'round';
  for (const b of B.values()) { ctx.strokeStyle = b.col; ctx.lineWidth = b.inF ? 2 : 1.5; ctx.globalAlpha = b.inF ? 1 : 0.1; ctx.stroke(b.p); }
  ctx.globalAlpha = 1;

  // 2) Nhánh
  const cm = matches[mIdx];
  (function draw(n) {
    if (n._sy + n._th < vt || n._sy > vb || n._x > vr) return;
    if (!(n._x + n._w < vl || n._y + n._h < vt || n._y > vb)) drawNode(n);
    if (n.children.length && !n.collapsed) for (const c of n.children) draw(c);
  })(tree);
  function drawNode(n) {
    const root = n._d === 0, isSel = n.id === selId, inF = !fs || fs.has(n.id);
    const isDrag = drag && drag.on && drag.node === n, isDrop = drag && drag.on && drag.t === n && drag.mode === 'in', isM = cm === n;
    ctx.globalAlpha = !inF ? 0.1 : isDrag ? 0.35 : 1;
    const col = colorOf(n);
    if (root) {
      ctx.fillStyle = T.card; ctx.strokeStyle = isM ? T.hl : isDrop ? T.accent : isSel ? T.ink : T.border; ctx.lineWidth = isM || isDrop ? 2.5 : isSel ? 2 : 1.5;
      rectP(n._x, n._y, n._w, n._h, 6); ctx.fill(); ctx.stroke();
    } else {
      ctx.strokeStyle = isM ? T.hl : isDrop ? T.accent : col; ctx.lineWidth = isM || isSel || isDrop ? 3 : 2;
      ctx.beginPath(); ctx.moveTo(n._x, n._y + n._h); ctx.lineTo(n._x + n._w, n._y + n._h); ctx.stroke();
      if (isM || isDrop || isSel) {
        ctx.fillStyle = isM ? T.hl + '30' : isDrop ? T.accent + '18' : T.sub + '22'; ctx.strokeStyle = isM ? T.hl : isDrop ? T.accent : T.sub; ctx.lineWidth = 1.2;
        if (isDrop) ctx.setLineDash([4, 4]);
        rectP(n._x - 5, n._y - 5, n._w + 10, n._h + 10, 5); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    if (!lod) {
      ctx.font = FONT(root); ctx.fillStyle = T.ink; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      const tx = root ? n._x + 12 : n._x + PX, by = n._y + n._lh - (root ? 0 : 4);
      for (let i = 0; i < n._l.length; i++) ctx.fillText(n._l[i], tx, by + i * n._lh);
      if (n._hn) { ctx.fillStyle = T.sub; ctx.font = 'bold 11px sans-serif'; ctx.fillText('≡', n._x + n._w - 14, (root ? n._y + n._h / 2 - 5 : n._y + n._h - 13) + 8); }
    }
    const b = collBtn(n);
    if (b) {
      if (n.collapsed) {
        ctx.fillStyle = T.sub; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.2832); ctx.fill();
        ctx.fillStyle = T.bg; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n.children.length, b.x, b.y);
      } else if (hoverId === n.id && !(drag && drag.on)) {
        ctx.fillStyle = T.card; ctx.strokeStyle = T.sub; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(b.x, b.y, 6, 0, 6.2832); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(b.x - 3, b.y); ctx.lineTo(b.x + 3, b.y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // 3) Sticky note
  for (const s of notes) {
    const isSel = s.id === selSt, isM = cm === s;
    ctx.globalAlpha = focusMode ? 0.1 : 1;
    ctx.fillStyle = T.sticky; ctx.strokeStyle = isM ? T.hl : isSel ? T.accent : T.line; ctx.lineWidth = isSel || isM ? 2 : 1.2;
    rectP(s.x, s.y, s.width, s.height, 4); ctx.fill(); ctx.stroke();
    if (!lod) {
      ctx.font = '500 13px "Segoe UI",system-ui,sans-serif'; ctx.fillStyle = T.ink; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      s.text.split('\n').forEach((l, j) => ctx.fillText(l, s.x + 10, s.y + 10 + j * 18));
    }
  }
  ctx.globalAlpha = 1;

  // 4) Xem trước kéo thả
  if (drag && drag.on) {
    const t = drag.t;
    if (t && drag.mode === 'in') {
      const sx = t._x + t._w, sy = t._d === 0 ? t._y + t._h / 2 : t._y + t._h, dx = (mouse.x - sx) * 0.45;
      ctx.strokeStyle = T.accent; ctx.lineWidth = 2; ctx.setLineDash([5, 5]); ctx.beginPath(); ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(sx + dx, sy, mouse.x - dx, mouse.y, mouse.x, mouse.y); ctx.stroke(); ctx.setLineDash([]);
    } else if (t) {
      const y = drag.mode === 'before' ? t._y - 6 : t._y + t._h + 6;
      ctx.strokeStyle = T.accent; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(t._x - 8, y); ctx.lineTo(t._x + t._w + 8, y); ctx.stroke();
    }
    const g = (drag.node.title || 'Branch').split('\n')[0]; ctx.font = '500 13px sans-serif';
    const bw = ctx.measureText(g).width + 24, bx = mouse.x + 12, by = mouse.y - 13;
    ctx.fillStyle = T.card; ctx.strokeStyle = T.accent; ctx.lineWidth = 1.5; rectP(bx, by, bw, 26, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = T.ink; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(g, bx + 12, by + 13);
  }
}

/* ---------- Hit-test (cắt theo dải dọc của cây con, không quét cả cây) ---------- */
function hitNode(x, y, n) {
  if (y < n._sy - 8 || y > n._sy + n._th + 8 || x < n._x - 8) return null;
  if (x >= n._x - 6 && x <= n._x + n._w + 6 && y >= n._y - 6 && y <= n._y + n._h + 6) return n;
  if (n.children.length && !n.collapsed) for (const c of n.children) { const f = hitNode(x, y, c); if (f) return f; }
  return null;
}
function hitBtn(x, y, n) {
  if (y < n._sy - 8 || y > n._sy + n._th + 8 || x < n._x - 8) return null;
  const b = collBtn(n);
  if (b && (x - b.x) ** 2 + (y - b.y) ** 2 <= (b.r + 4) ** 2) return n;
  if (n.children.length && !n.collapsed) for (const c of n.children) { const f = hitBtn(x, y, c); if (f) return f; }
  return null;
}
const hitSticky = (x, y) => { for (let i = notes.length - 1; i >= 0; i--) { const s = notes[i]; if (x >= s.x && x <= s.x + s.width && y >= s.y && y <= s.y + s.height) return s; } return null; };
const toWorld = e => ({ x: (e.clientX - tf.x) / tf.s, y: (e.clientY - tf.y) / tf.s });

/* ---------- Camera ---------- */
function zoomAt(cx, cy, f) {
  const o = tf.s, s = Math.min(4, Math.max(0.1, o * f)); tf.x = cx - (cx - tf.x) * (s / o); tf.y = cy - (cy - tf.y) * (s / o); tf.s = s; rr();
}
function panTo(wx, wy) { tf.x = innerWidth / 2 - wx * tf.s; tf.y = innerHeight / 2 - wy * tf.s; rr(); }
function fit() {
  if (dirty) layout(); let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  (function w(n) { a = Math.min(a, n._x); b = Math.min(b, n._y); c = Math.max(c, n._x + n._w); d = Math.max(d, n._y + n._h); if (!n.collapsed) n.children.forEach(w); })(tree);
  for (const s of notes) { a = Math.min(a, s.x); b = Math.min(b, s.y); c = Math.max(c, s.x + s.width); d = Math.max(d, s.y + s.height); }
  const s = Math.min(1.5, Math.max(0.1, Math.min((innerWidth - 180) / (c - a), (innerHeight - 160) / (d - b))));
  tf.s = s; tf.x = innerWidth / 2 - ((a + c) / 2) * s; tf.y = innerHeight / 2 - ((b + d) / 2) * s; rr();
}
function reveal(n) {
  if (dirty) layout(); const sx = n._x * tf.s + tf.x, sy = n._y * tf.s + tf.y;
  if (sx < 60 || sy < 80 || sx + n._w * tf.s > innerWidth - 60 || sy + n._h * tf.s > innerHeight - 60) panTo(n._x + n._w / 2, n._y + n._h / 2);
}

/* ---------- Sửa nội dung ---------- */
function fitInput() {
  if (!editing || editing.t !== 'n') return;
  const n = N(editing.id), r = n ? n._d === 0 : false, L = inp.value.split('\n'); let m = 0;
  for (const l of L) m = Math.max(m, tw(l || ' ', r));
  inp.style.width = Math.max(m * tf.s + 28, 80) + 'px';
  inp.style.height = Math.max(L.length * (r ? 26 : 20) * tf.s + 8, (r ? 34 : 26) * tf.s) + 'px';
}
function startEdit(n, o = {}) {
  finishEdit(); editing = { t: 'n', id: n.id }; selId = n.id; selSt = null;
  inp.value = n.title + (o.append || ''); const r = n._d === 0;
  Object.assign(inp.style, { left: n._x * tf.s + tf.x + 'px', top: n._y * tf.s + tf.y + 'px', fontSize: (r ? 18 : 14) * tf.s + 'px', fontWeight: r ? 700 : 500, display: 'block' });
  fitInput(); inp.focus();
  if (o.all) inp.select(); else { const l = inp.value.length; inp.setSelectionRange(l, l); }
  rr();
}
function startEditSticky(s, append) {
  finishEdit(); editing = { t: 's', id: s.id }; selSt = s.id; selId = null;
  inp.value = s.text + (append || '');
  Object.assign(inp.style, { left: s.x * tf.s + tf.x + 'px', top: s.y * tf.s + tf.y + 'px', width: s.width * tf.s + 'px', height: s.height * tf.s + 'px', fontSize: 13 * tf.s + 'px', fontWeight: 500, display: 'block' });
  inp.focus(); if (append == null) inp.select(); else { const l = inp.value.length; inp.setSelectionRange(l, l); }
  rr();
}
function finishEdit(cancel) {
  if (!editing) return; const e = editing; editing = null; quick = null;
  if (!cancel) {
    if (e.t === 's') {
      const s = notes.find(x => x.id === e.id);
      if (s) {
        s.text = inp.value.trim() || 'Ghi chú'; const L = s.text.split('\n'); let m = 80; mctx.font = '500 13px "Segoe UI",system-ui,sans-serif';
        L.forEach(l => { m = Math.max(m, mctx.measureText(l).width); }); s.width = Math.max(m + 24, 120); s.height = Math.max(L.length * 18 + 24, 60); commit();
      }
    } else {
      const n = N(e.id), v = inp.value.trim();
      if (n && v && v !== n.title) { n.title = v; dirty = true; commit(); }
    }
  }
  inp.style.display = 'none'; inp.blur(); rr();
}
inp.addEventListener('input', fitInput);
inp.addEventListener('blur', () => finishEdit());
inp.addEventListener('keydown', e => {
  if (quick && editing && editing.t === 'n' && e.key === quick.ch && performance.now() - quick.t < 300 && inp.value === quick.orig + quick.ch) {
    e.preventDefault(); const a = e.key.toLowerCase(); finishEdit(true);
    if (a === 'f') toggleFocus(); else { const n = N(selId); if (n) openDrawer(n); }
    return;
  }
  quick = null;
  if (e.key === 'Enter') {
    if (e.shiftKey || (editing && editing.t === 's')) { if (editing && editing.t === 'n') setTimeout(fitInput, 0); return; }
    e.preventDefault(); e.stopPropagation(); finishEdit();
  } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishEdit(true); }
  else if (e.key === 'Tab' && editing && editing.t === 'n') { e.preventDefault(); e.stopPropagation(); finishEdit(); addChild(); }
});

/* ---------- Thao tác với nhánh ---------- */
function sel(n) { selId = n.id; selSt = null; reveal(n); rr(); }
function addChild() {
  const p = N(selId); if (!p) return;
  p.collapsed = false; const c = { id: gid(), title: 'Subtopic', note: '', collapsed: false, children: [] };
  p.children.push(c); dirty = true; selId = c.id; commit(); layout(); reveal(c); startEdit(c, { all: true });
}
function addSibling() {
  const cur = N(selId); if (!cur) return; if (!cur._p) return addChild();
  const p = cur._p, c = { id: gid(), title: 'Topic', note: '', collapsed: false, children: [] };
  p.children.splice(p.children.indexOf(cur) + 1, 0, c); dirty = true; selId = c.id; commit(); layout(); reveal(c); startEdit(c, { all: true });
}
function deleteSel() {
  if (selSt) { notes = notes.filter(s => s.id !== selSt); selSt = null; selId = tree.id; commit(); rr(); return; }
  const n = N(selId); if (!n || !n._p) return;
  const p = n._p, i = p.children.indexOf(n); p.children.splice(i, 1);
  selId = p.children.length ? p.children[Math.max(0, i - 1)].id : p.id; dirty = true; commit(); rr();
}
function toggleCollapse(n) { if (n && n.children.length) { n.collapsed = !n.collapsed; dirty = true; commit(); rr(); } }
function toggleFocus() { focusMode = !focusMode; $('btn-focus').classList.toggle('on', focusMode); rr(); }
function nav(k) {
  const n = N(selId); if (!n) { selId = tree.id; rr(); return; }
  if (k === 'ArrowLeft') { if (n._p) sel(n._p); }
  else if (k === 'ArrowRight') { if (n.children.length) { if (n.collapsed) { n.collapsed = false; dirty = true; commit(); layout(); } sel(n.children[0]); } }
  else {
    const list = []; (function w(x) { if (x._d === n._d) list.push(x); if (!x.collapsed) x.children.forEach(w); })(tree);
    const t = list[list.indexOf(n) + (k === 'ArrowUp' ? -1 : 1)]; if (t) sel(t);
  }
}
function createSticky(x, y) {
  const s = { id: gid(), text: 'Ý tưởng tự do...', x, y, width: 140, height: 80 };
  notes.push(s); selSt = s.id; selId = null; commit(); startEditSticky(s);
}

/* ---------- Drawer ghi chú ---------- */
let dId = null;
function openDrawer(n) { dId = n.id; $('d-name').textContent = n.title || 'Topic'; dTa.value = n.note; $('drawer').classList.add('open'); setTimeout(() => { dTa.focus(); const l = dTa.value.length; dTa.setSelectionRange(l, l); }, 80); }
function closeDrawer() {
  if (dId) { const n = N(dId); if (n && n.note !== dTa.value) { n.note = dTa.value; dirty = true; } commit(); }
  dId = null; $('drawer').classList.remove('open'); dTa.blur(); rr();
}
$('d-close').onclick = closeDrawer;
dTa.addEventListener('input', () => {
  const n = dId && N(dId); if (!n) return; n.note = dTa.value;
  if ((n.note.trim() !== '') !== n._hn) { dirty = true; rr(); }
});
dTa.addEventListener('blur', () => { const n = dId && N(dId); if (n) { n.note = dTa.value; dirty = true; commit(); rr(); } });
let lastZ = 0;
dTa.addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dTa.blur(); return; }
  if (e.key.toLowerCase() === 'z' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const now = Date.now(), p = dTa.selectionStart, v = dTa.value;
    if (now - lastZ < 350 && p > 0 && v[p - 1].toLowerCase() === 'z') {
      e.preventDefault(); dTa.value = v.slice(0, p - 1) + v.slice(p); dTa.selectionStart = dTa.selectionEnd = p - 1; dTa.blur(); lastZ = 0; return;
    }
    lastZ = now;
  }
});

/* ---------- Tìm kiếm ---------- */
const sBar = $('search-bar');
function openSearch() { sBar.style.display = 'flex'; sInp.focus(); sInp.select(); }
function closeSearch() { sBar.style.display = 'none'; matches = []; mIdx = -1; sInp.blur(); rr(); }
function doSearch() {
  const q = sInp.value.trim().toLowerCase(); matches = []; mIdx = -1;
  if (q) {
    if (dirty) layout();
    (function w(n) { if (n.title.toLowerCase().includes(q) || n.note.toLowerCase().includes(q)) matches.push(n); n.children.forEach(w); })(tree);
    notes.forEach(s => { if (s.text.toLowerCase().includes(q)) matches.push(s); });
    if (matches.length) { mIdx = 0; showMatch(); return; }
  }
  $('search-count').textContent = '0/0'; rr();
}
function showMatch() {
  $('search-count').textContent = `${mIdx + 1}/${matches.length}`; const t = matches[mIdx];
  if (t.text !== undefined) { selSt = t.id; selId = null; panTo(t.x + t.width / 2, t.y + t.height / 2); }
  else {
    for (let p = t._p; p; p = p._p) if (p.collapsed) { p.collapsed = false; dirty = true; }
    if (dirty) layout(); selId = t.id; selSt = null; panTo(t._x + t._w / 2, t._y + t._h / 2);
  }
  rr();
}
const step = d => { if (matches.length) { mIdx = (mIdx + d + matches.length) % matches.length; showMatch(); } };
sInp.addEventListener('input', doSearch);
sInp.addEventListener('keydown', e => { if (e.key === 'Enter') step(e.shiftKey ? -1 : 1); else if (e.key === 'Escape') closeSearch(); });
$('s-next').onclick = () => step(1); $('s-prev').onclick = () => step(-1); $('s-close').onclick = closeSearch;

/* ---------- Bàn phím ---------- */
addEventListener('keydown', e => {
  const ae = document.activeElement;
  if ($('overlay').style.display === 'flex') { if (e.key === 'Escape') closeModal(); return; }
  if (editing || (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName))) return;
  const k = e.key, lk = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (k === 'Escape') { if ($('drawer').classList.contains('open')) { closeDrawer(); } else if (sBar.style.display === 'flex') closeSearch(); return; }
  if (ctrl) {
    if (lk === 'f') { e.preventDefault(); openSearch(); }
    else if (lk === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (lk === 'y') { e.preventDefault(); redo(); }
    else if (lk === '0') { e.preventDefault(); fit(); }
    else if (lk === 's') { e.preventDefault(); saveFile(); }
    else if (lk === 'c' || lk === 'x') {
      const n = N(selId); if (!n) return; e.preventDefault(); clip = clean(n, new Set());
      try { navigator.clipboard.writeText(n.title); } catch (_) {}
      if (lk === 'x') deleteSel();
    } else if (lk === 'v') {
      const t = N(selId); if (!clip || !t) return; e.preventDefault();
      const c = clean(clip, new Set(), true); t.children.push(c); t.collapsed = false; selId = c.id; dirty = true; commit(); layout(); reveal(c); rr();
    }
    return;
  }
  if (e.altKey) return;
  if (k.startsWith('Arrow')) { e.preventDefault(); nav(k); return; }
  if (k === 'Tab') { e.preventDefault(); addChild(); return; }
  if (k === 'Enter') { e.preventDefault(); addSibling(); return; }
  if (k === '/' || k === '\\') { e.preventDefault(); toggleCollapse(N(selId)); return; }
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSel(); return; }
  if (k === ' ' || k === 'F2') {
    e.preventDefault(); const n = N(selId), s = notes.find(x => x.id === selSt);
    if (n) startEdit(n); else if (s) startEditSticky(s); return;
  }
  // Gõ trực tiếp: không chặn phím (để bộ gõ tiếng Việt hoạt động), chỉ chuyển focus sang ô nhập
  if (k.length === 1 || k === 'Process' || k === 'Unidentified') {
    const n = N(selId), s = notes.find(x => x.id === selSt);
    if (n) { const orig = n.title; startEdit(n); if (lk === 'f' || lk === 'z') quick = { ch: k, t: performance.now(), orig }; }
    else if (s) startEditSticky(s, '');
  }
});

/* ---------- Chuột ---------- */
cv.addEventListener('mousedown', e => {
  if (e.button !== 0) return; finishEdit(); if (document.activeElement !== document.body) document.activeElement.blur();
  const w = toWorld(e); if (dirty) layout();
  const cb = hitBtn(w.x, w.y, tree); if (cb) { toggleCollapse(cb); return; }
  const st = hitSticky(w.x, w.y);
  if (st) { selSt = st.id; selId = null; sd = { s: st, ox: w.x - st.x, oy: w.y - st.y, moved: false }; rr(); return; }
  const n = hitNode(w.x, w.y, tree);
  if (n) { selId = n.id; selSt = null; if (n._p) drag = { cand: n, node: n, sx: e.clientX, sy: e.clientY, on: false, t: null, mode: 'in' }; }
  else { selId = null; selSt = null; pan = { x: e.clientX - tf.x, y: e.clientY - tf.y }; }
  rr();
});
cv.addEventListener('dblclick', e => {
  if (dirty) layout();
  const w = toWorld(e), n = hitNode(w.x, w.y, tree);
  if (n) { selId = n.id; selSt = null; startEdit(n); return; }
  const s = hitSticky(w.x, w.y); if (s) { startEditSticky(s); return; }
  createSticky(w.x - 70, w.y - 40);
});
addEventListener('mousemove', e => {
  if (!tree) return; const w = toWorld(e); mouse = w;
  if (sd) { sd.s.x = w.x - sd.ox; sd.s.y = w.y - sd.oy; sd.moved = true; rr(); return; }
  if (drag && !drag.on && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) { drag.on = true; cv.style.cursor = 'grabbing'; }
  if (drag && drag.on) {
    const t = hitNode(w.x, w.y, tree);
    if (t && t !== drag.node && !isUnder(t, drag.node)) {
      const ry = (w.y - t._y) / t._h; drag.t = t; drag.mode = !t._p ? 'in' : ry < 0.25 ? 'before' : ry > 0.75 ? 'after' : 'in';
    } else drag.t = null;
    rr();
  } else if (pan) { tf.x = e.clientX - pan.x; tf.y = e.clientY - pan.y; cv.style.cursor = 'grabbing'; rr(); }
  else if (e.target === cv) {
    if (dirty) layout();
    const hn = hitNode(w.x, w.y, tree), hs = hitSticky(w.x, w.y);
    cv.style.cursor = hs ? 'move' : hn ? (hn._p ? 'grab' : 'pointer') : 'default';
    const id = hn ? hn.id : null; if (id !== hoverId) { hoverId = id; rr(); }
  }
});
addEventListener('mouseup', () => {
  if (sd) { if (sd.moved) commit(); sd = null; }
  if (drag && drag.on && drag.t) {
    const dn = drag.node, t = drag.t, op = dn._p;
    if (op) {
      op.children.splice(op.children.indexOf(dn), 1);
      if (drag.mode === 'in') { t.children.push(dn); t.collapsed = false; }
      else { const tp = t._p; tp.children.splice(tp.children.indexOf(t) + (drag.mode === 'after' ? 1 : 0), 0, dn); }
      selId = dn.id; dirty = true; commit();
    }
  }
  drag = null; pan = null; cv.style.cursor = 'default'; rr();
});
cv.addEventListener('wheel', e => {
  e.preventDefault(); let dy = e.deltaY; if (e.deltaMode === 1) dy *= 16; dy = Math.max(-120, Math.min(120, dy));
  zoomAt(e.clientX, e.clientY, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015))); if (editing) finishEdit();
}, { passive: false });

/* ---------- Menu, tệp, xuất ---------- */
const ov = $('overlay'), openModal = () => { ov.style.display = 'flex'; }, closeModal = () => { ov.style.display = 'none'; };
$('m-close').onclick = closeModal; $('b-close').onclick = closeModal; ov.addEventListener('mousedown', e => { if (e.target === ov) closeModal(); });
function download(name, text, type) {
  const u = URL.createObjectURL(new Blob([text], { type })), a = document.createElement('a');
  a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
}
const fname = ext => (tree.title.split('\n')[0].replace(/[\\/:*?"<>|]/g, '').trim() || 'mymap') + ext;
let fh = null;
async function saveFile() {
  const data = JSON.stringify({ v: 2, tree, notes }, (k, v) => (k[0] === '_' ? undefined : v), 2);
  if (window.showSaveFilePicker) {
    try {
      if (!fh) fh = await showSaveFilePicker({ suggestedName: fname('.json'), types: [{ description: 'mymap', accept: { 'application/json': ['.json'] } }] });
      const wr = await fh.createWritable(); await wr.write(data); await wr.close(); toast('Đã lưu vào file ' + fh.name); return;
    } catch (e) { if (e.name === 'AbortError') return; fh = null; }
  }
  download(fname('.json'), data, 'application/json'); toast('Đã xuất file .json');
}
function toMd(n, d, out) {
  const t = n.title.replace(/\n/g, ' '); out.push(d === 0 ? '# ' + t : '  '.repeat(d - 1) + '- ' + t);
  if (n.note.trim()) n.note.trim().split('\n').forEach(l => out.push('  '.repeat(d === 0 ? 0 : d) + '> ' + l));
  n.children.forEach(c => toMd(c, d + 1, out)); return out;
}
function fromMd(txt) {
  let root = null, stack = [], hasRoot = false;
  for (const raw of txt.replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) continue;
    const m = raw.match(/^(\s*)(.*)$/), ind = m[1].replace(/\t/g, '  ').length; let t = m[2];
    if (t.startsWith('> ')) { const l = stack[stack.length - 1]; if (l) l.n.note += (l.n.note ? '\n' : '') + t.slice(2); continue; }
    let depth;
    if (/^#+\s/.test(t) && !root) { t = t.replace(/^#+\s+/, ''); depth = 0; hasRoot = true; }
    else { t = t.replace(/^(#+|[-*+])\s+/, ''); depth = Math.floor(ind / 2) + (hasRoot ? 1 : 0); }
    const n = { id: gid(), title: t, note: '', collapsed: false, children: [] };
    if (!root) { root = n; stack = [{ n, d: 0 }]; continue; }
    while (stack.length && stack[stack.length - 1].d >= depth) stack.pop();
    if (!stack.length) stack = [{ n: root, d: 0 }];
    stack[stack.length - 1].n.children.push(n); stack.push({ n, d: depth });
  }
  if (!root) throw new Error('empty'); return { tree: root, notes: [] };
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function exportSVG(png) {
  if (dirty) layout(); const pad = 60; let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  (function w(n) { a = Math.min(a, n._x); b = Math.min(b, n._y); c = Math.max(c, n._x + n._w); d = Math.max(d, n._y + n._h); if (!n.collapsed) n.children.forEach(w); })(tree);
  notes.forEach(s => { a = Math.min(a, s.x); b = Math.min(b, s.y); c = Math.max(c, s.x + s.width); d = Math.max(d, s.y + s.height); });
  const W = c - a + pad * 2, H = d - b + pad * 2, ox = pad - a, oy = pad - b;
  let o = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="${esc(T.bg)}"/><g font-family="Segoe UI, system-ui, sans-serif">`;
  (function p(n) {
    if (!n.children.length || n.collapsed) return;
    const sx = n._x + n._w + ox, sy = (n._d === 0 ? n._y + n._h / 2 : n._y + n._h) + oy;
    for (const k of n.children) { const ex = k._x + ox, ey = k._y + k._h + oy, dx = (ex - sx) * 0.45; o += `<path d="M ${sx} ${sy} C ${sx + dx} ${sy}, ${ex - dx} ${ey}, ${ex} ${ey}" fill="none" stroke="${colorOf(k)}" stroke-width="2" stroke-linecap="round"/>`; p(k); }
  })(tree);
  (function q(n) {
    const r = n._d === 0, x = n._x + ox, y = n._y + oy;
    o += r ? `<rect x="${x}" y="${y}" width="${n._w}" height="${n._h}" rx="6" fill="${esc(T.card)}" stroke="${esc(T.border)}" stroke-width="1.5"/>` : `<line x1="${x}" y1="${y + n._h}" x2="${x + n._w}" y2="${y + n._h}" stroke="${colorOf(n)}" stroke-width="2" stroke-linecap="round"/>`;
    n._l.forEach((l, i) => { o += `<text x="${r ? x + 12 : x + PX}" y="${y + n._lh - (r ? 0 : 4) + i * n._lh}" font-size="${r ? 20 : 15}" font-weight="${r ? 700 : 500}" fill="${esc(T.ink)}">${esc(l)}</text>`; });
    if (n._hn) o += `<text x="${x + n._w - 14}" y="${r ? y + n._h / 2 + 3 : y + n._h - 5}" font-size="11" font-weight="700" fill="${esc(T.sub)}">≡</text>`;
    if (n.collapsed && n.children.length) o += `<circle cx="${x + n._w + 12}" cy="${r ? y + n._h / 2 : y + n._h}" r="8" fill="${esc(T.sub)}"/><text x="${x + n._w + 12}" y="${(r ? y + n._h / 2 : y + n._h) + 3.5}" font-size="10" font-weight="700" text-anchor="middle" fill="${esc(T.bg)}">${n.children.length}</text>`;
    if (!n.collapsed) n.children.forEach(q);
  })(tree);
  notes.forEach(s => {
    const x = s.x + ox, y = s.y + oy; o += `<rect x="${x}" y="${y}" width="${s.width}" height="${s.height}" rx="4" fill="${esc(T.sticky)}" stroke="${esc(T.line)}" stroke-width="1.2"/>`;
    s.text.split('\n').forEach((l, j) => { o += `<text x="${x + 10}" y="${y + 23 + j * 18}" font-size="13" font-weight="500" fill="${esc(T.ink)}">${esc(l)}</text>`; });
  });
  o += '</g></svg>';
  if (!png) { download(fname('.svg'), o, 'image/svg+xml;charset=utf-8'); toast('Đã xuất SVG'); return; }
  const img = new Image(), k = Math.min(2, 8000 / Math.max(W, H));
  img.onload = () => { const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k); const x = c.getContext('2d'); x.scale(k, k); x.drawImage(img, 0, 0, W, H); c.toBlob(b => { if (!b) return toast('Bản đồ quá lớn để xuất PNG'); const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = fname('.png'); a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); toast('Đã xuất PNG'); }); };
  img.onerror = () => toast('Không xuất được PNG'); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(o);
}
function loadInto(p, msg) { fh = null; tree = p.tree; notes = p.notes; dirty = true; layout(); selId = tree.id; selSt = null; matches = []; commit(); fit(); closeModal(); if (msg) toast(msg); }
$('b-save').onclick = () => { closeModal(); saveFile(); };
$('b-svg').onclick = () => { exportSVG(); closeModal(); };
$('b-png').onclick = () => { exportSVG(true); closeModal(); };
$('b-md').onclick = () => { if (dirty) layout(); download(fname('.md'), toMd(tree, 0, []).join('\n') + '\n', 'text/markdown;charset=utf-8'); toast('Đã xuất Markdown'); closeModal(); };
$('b-open').onclick = () => $('file').click();
$('b-new').onclick = () => loadInto({ tree: blank(), notes: [] }, 'Đã tạo mới — Ctrl+Z để hoàn tác');
$('file').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return; const rd = new FileReader();
  rd.onload = () => {
    try { loadInto(/\.(md|txt)$/i.test(f.name) ? fromMd(rd.result) : parseState(rd.result), 'Đã mở ' + f.name); }
    catch (_) { toast('File không hợp lệ'); }
  };
  rd.readAsText(f); e.target.value = '';
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { const dt = new DataTransfer(); dt.items.add(f); $('file').files = dt.files; $('file').dispatchEvent(new Event('change')); } });

$('o-theme').onchange = e => { S.theme = e.target.value; saveSettings(); readTheme(); };
$('o-color').onchange = e => { S.colorful = e.target.checked; saveSettings(); rr(); };
function saveSettings() { try { localStorage.setItem('mymap_settings', JSON.stringify(S)); } catch (_) {} }

document.querySelectorAll('#toolbar button').forEach(b => b.addEventListener('click', () => {
  const a = b.dataset.a;
  if (a === 'undo') undo(); else if (a === 'redo') redo(); else if (a === 'zin') zoomAt(innerWidth / 2, innerHeight / 2, 1.25);
  else if (a === 'zout') zoomAt(innerWidth / 2, innerHeight / 2, 0.8); else if (a === 'fit') fit(); else if (a === 'focus') toggleFocus();
  else if (a === 'search') openSearch(); else if (a === 'menu') openModal();
}));
let rsT; addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(resize, 60); });

/* ---------- Khởi động ---------- */
function oldDbGet() {   // dữ liệu lưu ở bản đặt tên cũ
  return new Promise(res => {
    try {
      const r = indexedDB.open('rim' + 'map'); r.onupgradeneeded = () => { try { r.transaction && r.transaction.abort(); } catch (_) {} res(null); };
      r.onsuccess = () => { try { const q = r.result.transaction('kv').objectStore('kv').get('state'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (_) { res(null); } };
      r.onerror = () => res(null);
    } catch (_) { res(null); }
  });
}
async function init() {
  try { Object.assign(S, JSON.parse(localStorage.getItem('mymap_settings') || localStorage.getItem('rim' + 'map_settings') || '{}')); } catch (_) {}
  $('o-theme').value = S.theme; $('o-color').checked = S.colorful;
  readTheme(); resize();
  let str = null;
  try { str = await DB.get('state'); } catch (_) {}
  if (!str) str = await oldDbGet();
  if (!str) { try { str = localStorage.getItem('rimmap_state_v7_clean'); } catch (_) {} }   // chuyển dữ liệu từ bản cũ
  try { if (str) { const p = parseState(str); tree = p.tree; notes = p.notes; } } catch (_) { toast('Dữ liệu cũ bị lỗi, đã tạo bản đồ mới'); }
  if (!tree) { tree = blank(); notes = []; }
  layout(); selId = tree.id; tf.y = Math.max(80, Math.round(innerHeight / 2 - 40)); cur = ser();
  setStatus('Sẵn sàng'); rr();
}
init();
if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
