// Kontrol PTZ (geser/zoom) lewat ONVIF untuk halaman Multiview.
// Sambungan ke kamera disimpan sementara (10 menit) supaya tombol terasa cepat. Gerakan berhenti otomatis kalau tidak diperbarui
// (pengaman jika tombol dilepas tapi perintah berhenti tidak sampai).
'use strict';
let Cam = null;
try { ({ Cam } = require('onvif')); } catch (_) { Cam = null; }

const clamp = (n) => { n = Number(n); if (!isFinite(n)) return 0; return Math.max(-1, Math.min(1, n)); };
const ID_RE = /^[0-9a-f]{8}$/;
const XY_GENERIC = 'http://www.onvif.org/ver10/tptz/PanTiltSpaces/VelocityGenericSpace';
const Z_GENERIC = 'http://www.onvif.org/ver10/tptz/ZoomSpaces/VelocityGenericSpace';
const SPACE_ERR = /space|invalid|argument|InvalidArgVal/i;

// Beberapa kamera menolak gerakan tanpa menyebut "space" (jenis satuan kecepatan) dan menjawab "Invalid space".
// Daftar space yang didukung dibaca dari kamera (GetNodes); kalau gagal dipakai nama standar ONVIF, terakhir tanpa space.
function discover(cam) {
  return new Promise((resolve) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, 3000);
    try {
      cam.getNodes((err, nodes, xml) => {
        if (done) return; done = true; clearTimeout(t);
        if (err || !xml) return resolve(null);
        const x = String(xml);
        const xy = /ContinuousPanTiltVelocitySpace[^>]*>\s*<[^>]*URI[^>]*>\s*([^<\s]+)/i.exec(x);
        const z = /ContinuousZoomVelocitySpace[^>]*>\s*<[^>]*URI[^>]*>\s*([^<\s]+)/i.exec(x);
        resolve({ xy: xy && xy[1], zoom: z && z[1] });
      });
    } catch (_) { if (!done) { done = true; clearTimeout(t); resolve(null); } }
  });
}

// ---- posisi langsung (slider): AbsoluteMove + baca posisi (GetStatus) ----
const numOf = (v) => { const n = parseFloat(v); return isFinite(n) ? n : null; };
function rangeIn(block, tag) { // <tt:XRange><tt:Min>-1</tt:Min><tt:Max>1</tt:Max></tt:XRange>
  const m = new RegExp('<(?:\\w+:)?' + tag + '>([\\s\\S]*?)</(?:\\w+:)?' + tag + '>', 'i').exec(block || '');
  if (!m) return null;
  const mn = /<(?:\w+:)?Min>\s*([^<\s]+)/i.exec(m[1]); const mx = /<(?:\w+:)?Max>\s*([^<\s]+)/i.exec(m[1]);
  const a = mn && numOf(mn[1]); const b = mx && numOf(mx[1]);
  return (a !== null && b !== null && b > a) ? [a, b] : null;
}
function discoverAbs(cam) {
  return new Promise((resolve) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, 3000);
    try {
      cam.getNodes((err, nodes, xml) => {
        if (done) return; done = true; clearTimeout(t);
        if (err || !xml) return resolve(null);
        const x = String(xml);
        const pt = /<(?:\w+:)?AbsolutePanTiltPositionSpace>([\s\S]*?)<\/(?:\w+:)?AbsolutePanTiltPositionSpace>/i.exec(x);
        const zz = /<(?:\w+:)?AbsoluteZoomPositionSpace>([\s\S]*?)<\/(?:\w+:)?AbsoluteZoomPositionSpace>/i.exec(x);
        const uri = (b) => { const m = b && /<(?:\w+:)?URI>\s*([^<\s]+)/i.exec(b[1]); return m ? m[1] : undefined; };
        resolve({ has: !!(pt || zz), xyspace: uri(pt), zoomspace: uri(zz), xr: pt && rangeIn(pt[1], 'XRange'), yr: pt && rangeIn(pt[1], 'YRange'), zr: zz && rangeIn(zz[1], 'XRange') });
      });
    } catch (_) { if (!done) { done = true; clearTimeout(t); resolve(null); } }
  });
}
const NOTIMPL = /not implemented|optional action|ActionNotSupported|not supported|no such/i;
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const getPos = (cam) => new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), 2500);
  try { cam.getStatus({}, (err, s) => { clearTimeout(t); resolve(err || !s || !s.position ? null : { x: Number(s.position.x), y: Number(s.position.y), zoom: Number(s.position.zoom) }); }); }
  catch (_) { clearTimeout(t); resolve(null); }
});
const fr = (v, r) => Math.max(0, Math.min(1, (Number(v) - r[0]) / (r[1] - r[0])));
const unfr = (f, r) => r[0] + Math.max(0, Math.min(1, Number(f))) * (r[1] - r[0]);


function createPtz({ getTarget, log, camClass, connectTimeout = 6000, idleMs = 600000, safetyMs = 2500 }) {
  const CamC = camClass || Cam;
  const conns = new Map(); // id -> { key, promise, t }
  const variants = new Map(); // id|key -> { list, vi }
  const timers = new Map(); // id -> timeout pengaman

  function connect(id) {
    const tg = getTarget(id);
    if (!tg || tg.password == null) return Promise.reject(new Error(!tg ? 'Kamera tidak ditemukan' : 'Password tersimpan tidak terbaca'));
    const key = `${tg.host}:${tg.port}:${tg.username}`;
    const cur = conns.get(id);
    if (cur && cur.key === key && Date.now() - cur.t < idleMs) { cur.t = Date.now(); return cur.promise; }
    if (!CamC) return Promise.reject(new Error('Pustaka ONVIF belum terpasang'));
    const promise = new Promise((resolve, reject) => {
      let done = false;
      const t = setTimeout(() => { if (!done) { done = true; reject(new Error('Kamera tidak menjawab')); } }, connectTimeout + 4000);
      try {
        // eslint-disable-next-line no-new
        new CamC({ hostname: tg.host, port: tg.port, username: tg.username, password: tg.password, timeout: connectTimeout, preserveAddress: true }, function onConnect(err) {
          if (done) return; done = true; clearTimeout(t);
          if (err) return reject(new Error(err.message || 'Gagal tersambung'));
          if (!(this.uri && this.uri.ptz)) return reject(Object.assign(new Error('Kamera ini tidak melaporkan fitur PTZ (geser/zoom)'), { noPtz: true }));
          try {
            const pr = (this.profiles || []).map((x) => `${(x.$ && x.$.token) || '?'}${x.PTZConfiguration ? '(PTZ)' : ''}`).join(',');
            if (log) log('INFO', `PTZ ${id}: tersambung ONVIF; profil aktif=${this.activeSource && this.activeSource.profileToken}; profil=[${pr}]; alamat PTZ=${this.uri.ptz && (this.uri.ptz.href || this.uri.ptz.path)}`);
          } catch (_) {}
          resolve(this);
        });
      } catch (e) { if (!done) { done = true; clearTimeout(t); reject(e); } }
    });
    const ent = { key, promise, t: Date.now() };
    conns.set(id, ent);
    promise.catch(() => { if (conns.get(id) === ent) conns.delete(id); });
    return promise;
  }

  const call = (cam, fn, opt) => new Promise((resolve, reject) => { cam[fn](opt, (err) => (err ? reject(err) : resolve())); });

  async function stop(id) {
    if (!ID_RE.test(String(id))) return { ok: false, error: 'ID kamera tidak valid' };
    if (timers.has(id)) { clearTimeout(timers.get(id)); timers.delete(id); }
    try { const cam = await connect(id); await call(cam, 'stop', { panTilt: true, zoom: true }); return { ok: true }; }
    catch (e) { conns.delete(id); return { ok: false, error: String(e.message || e).slice(0, 160) }; }
  }

  async function variantsOf(id, cam) {
    const tg = getTarget(id); const key = id + '|' + (tg ? `${tg.host}:${tg.port}` : '');
    let v = variants.get(key);
    if (!v) {
      const d = await discover(cam); const list = [];
      if (log) log('INFO', `PTZ ${id}: satuan kecepatan dari kamera: ${d ? JSON.stringify(d) : 'tidak terbaca (GetNodes gagal)'}`);
      if (d && (d.xy || d.zoom)) list.push({ xyspace: d.xy || XY_GENERIC, zoomspace: d.zoom || Z_GENERIC });
      if (!list.length || list[0].xyspace !== XY_GENERIC || list[0].zoomspace !== Z_GENERIC) list.push({ xyspace: XY_GENERIC, zoomspace: Z_GENERIC });
      list.push({});
      v = { list, vi: 0 }; variants.set(key, v);
    }
    return v;
  }

  // Pemeriksaan sekali per kamera untuk log: konfigurasi PTZ yang ada di kamera dan posisi sebelum/sesudah gerak.
  const probed = new Set();
  const statusOf = (cam) => new Promise((resolve) => {
    const t = setTimeout(() => resolve('tidak menjawab'), 2500);
    try { cam.getStatus({}, (err, st) => { clearTimeout(t); resolve(err ? 'galat: ' + String(err.message).slice(0, 80) : JSON.stringify(st && (st.position || st)).slice(0, 200)); }); } catch (e) { clearTimeout(t); resolve('galat: ' + e.message); }
  });
  async function probeBefore(id, cam) {
    if (!log || probed.has(id)) return false;
    probed.add(id);
    await new Promise((resolve) => {
      const t = setTimeout(() => { log('INFO', `PTZ ${id}: GetConfigurations tidak menjawab`); resolve(); }, 3000);
      try { cam.getConfigurations((err, cfg) => { clearTimeout(t); log('INFO', `PTZ ${id}: konfigurasi PTZ di kamera: ` + (err ? 'galat ' + String(err.message).slice(0, 100) : Object.keys(cfg || {}).join(',') || '(kosong)')); resolve(); }); } catch (e) { clearTimeout(t); resolve(); }
    });
    log('INFO', `PTZ ${id}: posisi sebelum gerak: ${await statusOf(cam)}`);
    return true;
  }

  async function move(id, p) {
    if (!ID_RE.test(String(id))) return { ok: false, error: 'ID kamera tidak valid' };
    const x = clamp(p && p.x), y = clamp(p && p.y), zoom = clamp(p && p.zoom);
    if (!x && !y && !zoom) return stop(id);
    try {
      const cam = await connect(id);
      const v = await variantsOf(id, cam);
      const first = await probeBefore(id, cam);
      let lastErr = null, okv = false;
      for (let k = v.vi; k < v.list.length; k++) {
        const opt = Object.assign({ x, y, zoom }, v.list[k]);
        if (zoom && !x && !y) opt.onlySendZoom = true; else if ((x || y) && !zoom) opt.onlySendPanTilt = true;
        try { await call(cam, 'continuousMove', opt); v.vi = k; okv = true; break; }
        catch (e) { lastErr = e; if (log) log('WARN', `PTZ ${id}: cara ${k + 1}/${v.list.length} ditolak: ${String(e && e.message).slice(0, 200)}`); if (!SPACE_ERR.test(String(e && e.message))) break; }
      }
      if (!okv) throw lastErr || new Error('PTZ gagal');
      if (first) { if (log) log('INFO', `PTZ ${id}: perintah gerak DITERIMA kamera (cara ${v.vi + 1}, x=${x} y=${y} zoom=${zoom}, profil=${cam.activeSource && cam.activeSource.profileToken})`); setTimeout(async () => { log('INFO', `PTZ ${id}: posisi sesudah gerak: ${await statusOf(cam)}`); }, 900).unref(); }
      if (timers.has(id)) clearTimeout(timers.get(id));
      const t = setTimeout(() => { timers.delete(id); stop(id).catch(() => {}); }, safetyMs); t.unref();
      timers.set(id, t);
      return { ok: true };
    } catch (e) {
      conns.delete(id);
      if (log) log('WARN', `PTZ ${id}: gagal: ${String(e && e.message).slice(0, 200)}`);
      return { ok: false, noPtz: !!e.noPtz, error: String(e.message || e).slice(0, 160) };
    }
  }

  // Posisi langsung. Nilai slider 0..1 (0.5 = tengah) diubah ke jangkauan yang dilaporkan kamera (biasanya -1..1).
  const absInfo = new Map();
  async function absOf(id, cam) {
    const tg = getTarget(id); const key = id + '|' + (tg ? `${tg.host}:${tg.port}` : '');
    if (!absInfo.has(key)) {
      const d = (await discoverAbs(cam)) || { has: false };
      if (log) log('INFO', `PTZ ${id}: posisi langsung: ${d.has ? 'didukung' : 'tidak terdaftar di kamera'}; jangkauan pan=${JSON.stringify(d.xr || null)} tilt=${JSON.stringify(d.yr || null)} zoom=${JSON.stringify(d.zr || null)}`);
      absInfo.set(key, d);
    }
    return absInfo.get(key);
  }
  const rangesOf = (d) => ({ rx: (d && d.xr) || [-1, 1], ry: (d && d.yr) || [-1, 1], rz: (d && d.zr) || [0, 1] });

  async function status(id) {
    if (!ID_RE.test(String(id))) return { ok: false, error: 'ID kamera tidak valid' };
    try {
      const cam = await connect(id);
      const info = await absOf(id, cam);
      const { rx, ry, rz } = rangesOf(info);
      const st = await new Promise((resolve) => {
        const t = setTimeout(() => resolve(null), 3000);
        try { cam.getStatus({}, (err, s) => { clearTimeout(t); resolve(err ? null : s); }); } catch (_) { clearTimeout(t); resolve(null); }
      });
      const pos = st && st.position;
      const read = !!(pos && isFinite(Number(pos.x)) && isFinite(Number(pos.y)));
      return { ok: true, read, abs: !!(info && info.has), pan: read ? fr(pos.x, rx) : 0.5, tilt: read ? fr(pos.y, ry) : 0.5, zoom: pos && isFinite(Number(pos.zoom)) ? fr(pos.zoom, rz) : 0 };
    } catch (e) {
      conns.delete(id);
      return { ok: false, noPtz: !!e.noPtz, error: String(e.message || e).slice(0, 160) };
    }
  }

  const toTgt = (p, rg) => { const t = {}; if (p && p.x !== undefined && p.y !== undefined && isFinite(Number(p.x)) && isFinite(Number(p.y))) { t.x = unfr(p.x, rg.rx); t.y = unfr(p.y, rg.ry); } if (p && p.zoom !== undefined && isFinite(Number(p.zoom))) t.zoom = unfr(p.zoom, rg.rz); return t; };
  const absBroken = new Set(); // kamera yang menjawab "Optional Action Not Implemented" untuk AbsoluteMove
  const loops = new Map(); // id -> { target, rg } (gerak bertahap yang sedang berjalan)

  // Cadangan untuk kamera yang tidak punya AbsoluteMove: gerak biasa (ContinuousMove) sambil membaca posisi (GetStatus),
  // berhenti begitu posisi sampai di target. Target boleh diubah selagi berjalan (loop.target).
  async function steer(id, cam, loop) {
    const rg = loop.rg; const t0 = Date.now(); let lastPos = null, lastMoveT = Date.now(), everMoved = false, worse = 0, lastErr = null;
    for (;;) {
      if (Date.now() - t0 > 25000) { await stop(id); return { ok: true, note: 'batas waktu' }; }
      const pos = await getPos(cam);
      if (!pos || !isFinite(pos.x) || !isFinite(pos.y)) { await stop(id); return { ok: false, error: 'Kamera tidak melaporkan posisinya, slider tidak bisa dipakai di kamera ini' }; }
      const tg = loop.target; const v = { x: 0, y: 0, zoom: 0 }; let errN = 0;
      const axis = (k, tv, r) => {
        if (tv === undefined || !isFinite(pos[k])) return;
        const w = r[1] - r[0]; const e = tv - pos[k]; errN = Math.max(errN, Math.abs(e) / w);
        if (Math.abs(e) > 0.025 * w) v[k] = Math.sign(e) * Math.min(0.6, Math.max(0.15, (Math.abs(e) / w) * 2));
      };
      axis('x', tg.x, rg.rx); axis('y', tg.y, rg.ry); axis('zoom', tg.zoom, rg.rz);
      if (!v.x && !v.y && !v.zoom) { await stop(id); return { ok: true }; }
      if (lastPos) { const d = Math.abs(pos.x - lastPos.x) + Math.abs(pos.y - lastPos.y) + (isFinite(pos.zoom) && isFinite(lastPos.zoom) ? Math.abs(pos.zoom - lastPos.zoom) : 0); if (d > 0.002) { everMoved = true; lastMoveT = Date.now(); } }
      if (Date.now() - lastMoveT > 1800) { await stop(id); return everMoved ? { ok: true, note: 'mentok' } : { ok: false, error: 'Posisi kamera tidak berubah saat digerakkan, slider tidak bisa dipakai di kamera ini' }; }
      if (lastErr !== null && everMoved && errN > lastErr + 0.02) worse++; else worse = 0;
      if (worse >= 4) { await stop(id); return { ok: false, error: 'Arah gerak tidak cocok dengan posisi yang dilaporkan kamera' }; }
      lastErr = errN; lastPos = pos;
      const r = await move(id, v);
      if (!r.ok) return r;
      await sleepMs(220);
    }
  }

  async function moveToNow(id, p) {
    const hasPT = p && p.x !== undefined && p.y !== undefined && isFinite(Number(p.x)) && isFinite(Number(p.y));
    const hasZ = p && p.zoom !== undefined && isFinite(Number(p.zoom));
    if (!hasPT && !hasZ) return { ok: false, error: 'Tidak ada posisi yang dikirim' };
    try {
      const cam = await connect(id);
      const info = await absOf(id, cam);
      const rg = rangesOf(info);
      const tg0 = getTarget(id); const key = id + '|' + (tg0 ? `${tg0.host}:${tg0.port}` : '');
      if (!absBroken.has(key)) {
        const base = toTgt(p, rg);
        if (hasPT && !hasZ) base.onlySendPanTilt = true; else if (hasZ && !hasPT) base.onlySendZoom = true;
        const list = [];
        if (info && (info.xyspace || info.zoomspace)) list.push({ xyspace: info.xyspace, zoomspace: info.zoomspace });
        list.push({});
        let lastErr = null;
        for (let k = 0; k < list.length; k++) {
          try { await call(cam, 'absoluteMove', Object.assign({}, base, { x: base.x, y: base.y, zoom: base.zoom }, list[k])); return { ok: true }; }
          catch (e) { lastErr = e; if (log) log('WARN', `PTZ ${id}: posisi langsung cara ${k + 1}/${list.length} ditolak: ${String(e && e.message).slice(0, 200)}`); if (!SPACE_ERR.test(String(e && e.message)) && !NOTIMPL.test(String(e && e.message))) break; }
        }
        if (lastErr && NOTIMPL.test(String(lastErr.message || lastErr))) {
          absBroken.add(key);
          if (log) log('INFO', `PTZ ${id}: kamera tidak punya AbsoluteMove; slider memakai gerak bertahap sambil membaca posisi (GetStatus)`);
        } else throw lastErr || new Error('Posisi langsung gagal');
      }
      const loop = { target: toTgt(p, rg), rg };
      loops.set(id, loop);
      try { return await steer(id, cam, loop); }
      finally { loops.delete(id); stop(id).catch(() => {}); }
    } catch (e) {
      conns.delete(id);
      return { ok: false, noPtz: !!e.noPtz, error: String(e.message || e).slice(0, 160) };
    }
  }
  // Satu perintah posisi per kamera dalam satu waktu; yang datang selagi sibuk digabung dan dikirim sesudahnya (yang terbaru menang).
  const abBusy = new Map();
  async function moveTo(id, p) {
    if (!ID_RE.test(String(id))) return { ok: false, error: 'ID kamera tidak valid' };
    const lp = loops.get(id);
    if (lp) { Object.assign(lp.target, toTgt(p, lp.rg)); return { ok: true, queued: true }; } // gerak bertahap sedang jalan: cukup ganti targetnya
    const b = abBusy.get(id);
    if (b) { b.pending = Object.assign({}, b.pending || {}, p || {}); return { ok: true, queued: true }; }
    abBusy.set(id, { pending: null });
    let r;
    try { r = await moveToNow(id, p); }
    finally { const x = abBusy.get(id); abBusy.delete(id); if (x && x.pending) setImmediate(() => { moveTo(id, x.pending).catch(() => {}); }); }
    return r;
  }

  return { move, stop, status, moveTo, stopAll: () => { for (const id of [...timers.keys()]) stop(id).catch(() => {}); } };
}

module.exports = { createPtz };
