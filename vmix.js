// Link vMix: stream video bersih per kamera (tanpa tombol/tulisan) untuk input "Stream" di vMix atau pemutar lain.
// - Stream besar diambil dari perekam 24 jam (kamera tetap ditarik SEKALI), stream kecil lewat relay biasa.
// - Link memakai kunci rahasia (bukan login) dan hanya dilayani untuk alamat jaringan lokal / Tailscale.
// - Pengaturan disimpan di vmix.json (tidak ada di GitHub, tidak ditimpa pembaruan).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ds } = require('./ui-kit');

const ID_RE = /^[0-9a-f]{8}$/;

function createVmixStore(dir) {
  const file = path.join(dir, 'vmix.json');
  let S = { key: '', bagikan: [] };
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && typeof d.key === 'string') S.key = d.key; if (d && Array.isArray(d.bagikan)) S.bagikan = d.bagikan.filter((x) => ID_RE.test(String(x))); } catch (_) {}
  const save = () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(S, null, 2)); fs.renameSync(file + '.tmp', file); } catch (_) {} };
  const newKey = () => { S.key = crypto.randomBytes(12).toString('hex'); save(); return S.key; };
  if (!/^[0-9a-f]{24}$/.test(S.key)) newKey();
  const keyOk = (k) => { const a = Buffer.from(String(k || '')); const b = Buffer.from(S.key); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const sharing = (id) => S.bagikan.includes(String(id));
  const setShare = (id, on) => { id = String(id); if (!ID_RE.test(id)) return false; const has = sharing(id); if (on && !has) S.bagikan.push(id); if (!on && has) S.bagikan = S.bagikan.filter((x) => x !== id); save(); return has !== !!on; };
  return { keyOk, sharing, setShare, newKey, get key() { return S.key; } };
}

// Hanya alamat lokal: 127.x, 10.x, 172.16-31.x, 192.168.x, dan Tailscale 100.64.0.0/10.
function localIp(ip) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(String(ip || '').replace(/^::ffff:/, ''));
  if (!m) return ip === '::1';
  const a = +m[1], b = +m[2];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

const css = `
.vm-list{display:flex;flex-direction:column;gap:10px}
.vm-cam{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:12px 14px}
.vm-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.vm-top b{font-size:15px}.vm-top .grow{flex:1}
.vm-st{font-size:12px;opacity:.75}
.vm-link{display:flex;gap:8px;align-items:center;margin-top:8px}
.vm-link code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;padding:7px 9px;border-radius:8px;background:var(--bg);border:1px solid var(--bd);user-select:all}
.vm-link span{width:48px;font-size:12px;opacity:.75;flex:none}
.vm-sw{display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer}
.vm-sw input{width:18px;height:18px}
.vm-help{font-size:13px;line-height:1.5;opacity:.85;margin:0 0 12px}
.vm-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 12px}
.vm-bar input{flex:1;min-width:180px}
`;

const body = `<div style="padding:16px;max-width:980px">
<p class="vm-help">Tempel link di vMix: <b>Add Input → Stream / SRT</b>, pilih <b>Stream</b>, lalu tempel link. Video tampil bersih tanpa tombol. <b>Besar</b> memakai stream kamera resolusi penuh yang diambil dari perekam 24 jam, jadi kamera tidak ditarik dua kali. Nyalakan <b>Bagikan stream besar</b> dulu untuk kamera yang mau dipakai (rekaman kamera itu jeda beberapa detik saat dinyalakan). <b>Kecil</b> bisa langsung dipakai.</p>
<div class="vm-bar"><label for="vmHost" style="font-size:13px">Alamat PC program</label><input class="inp" id="vmHost" placeholder="mis. 100.96.132.96:3000"><button class="btn" type="button" id="vmRekey">Ganti kunci</button></div>
<p class="vm-help" style="margin-top:-6px">Pakai alamat yang bisa dijangkau PC vMix (IP Tailscale atau IP lokal PC program). Kalau kunci diganti, semua link lama berhenti bekerja.</p>
<div class="vm-list" id="vmList"><p class="vm-help">Memuat...</p></div></div>`;

function vmixApp() {
  var $ = function (id) { return document.getElementById(id); };
  var esc = DS.esc, S = { d: null };
  try { $('vmHost').value = localStorage.getItem('bm:vmixHost') || location.host; } catch (e) { $('vmHost').value = location.host; }
  function api(u, b) { return fetch(u, b === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(function (r) { return r.json(); }); }
  function link(c, q) { return 'http://' + ($('vmHost').value.trim() || location.host) + '/vmix/' + c.id + '.ts?q=' + q + '&k=' + S.d.key; }
  function draw() {
    var d = S.d; if (!d) return;
    if (!d.cams.length) { $('vmList').innerHTML = '<p class="vm-help">Belum ada kamera ONVIF terdaftar.</p>'; return; }
    $('vmList').innerHTML = d.cams.map(function (c) {
      var st = !c.rec ? 'Perekam belum jalan untuk kamera ini' : (c.share ? (c.rec.sharing ? 'Stream besar dibagikan' + (c.rec.viewers ? ' · ' + c.rec.viewers + ' penonton' : '') : 'Menyiapkan berbagi...') : (c.rec.recording ? 'Merekam' : 'Perekam belum mendapat gambar'));
      return '<div class="vm-cam"><div class="vm-top"><b>' + esc(c.name) + '</b><span class="vm-st">' + esc(c.host) + ' · ' + esc(st) + '</span><span class="grow"></span>'
        + '<label class="vm-sw"><input type="checkbox" data-share="' + c.id + '"' + (c.share ? ' checked' : '') + '>Bagikan stream besar</label></div>'
        + '<div class="vm-link"><span>Besar</span><code>' + esc(link(c, 'main')) + '</code><button class="btn" type="button" data-copy="' + c.id + '|main">Salin</button></div>'
        + '<div class="vm-link"><span>Kecil</span><code>' + esc(link(c, 'sub')) + '</code><button class="btn" type="button" data-copy="' + c.id + '|sub">Salin</button></div></div>';
    }).join('');
  }
  function load() { return api('/api/vmix').then(function (d) { if (d && d.ok) { S.d = d; draw(); } }).catch(function () {}); }
  $('vmHost').oninput = function () { try { localStorage.setItem('bm:vmixHost', $('vmHost').value.trim()); } catch (e) {} draw(); };
  $('vmList').onclick = function (ev) {
    var t = ev.target, cp = t && t.getAttribute && t.getAttribute('data-copy');
    if (cp) { var a = cp.split('|'), c = S.d.cams.filter(function (x) { return x.id === a[0]; })[0]; if (c) DS.copy(link(c, a[1]), function (ok) { DS.toast(ok ? 'Link disalin' : 'Gagal menyalin, blok teksnya lalu salin manual.', ok ? {} : { bad: true }); }); }
  };
  $('vmList').onchange = function (ev) {
    var t = ev.target, id = t && t.getAttribute && t.getAttribute('data-share'); if (!id) return;
    t.disabled = true;
    api('/api/vmix/share', { id: id, on: t.checked }).then(function (r) { DS.toast(r && r.ok ? (t.checked ? 'Berbagi dinyalakan. Rekaman kamera ini jeda beberapa detik.' : 'Berbagi dimatikan.') : ((r && r.error) || 'Gagal.'), r && r.ok ? {} : { bad: true }); return load(); }).catch(function () { DS.toast('Gagal (koneksi terputus?).', { bad: true }); }).then(function () { t.disabled = false; });
  };
  $('vmRekey').onclick = function () {
    if (!confirm('Ganti kunci? Semua link vMix lama berhenti bekerja dan harus ditempel ulang.')) return;
    api('/api/vmix/rekey', {}).then(function (r) { if (r && r.ok) { DS.toast('Kunci diganti.'); load(); } else DS.toast('Gagal mengganti kunci.', { bad: true }); });
  };
  load(); setInterval(load, 5000);
}

const page = () => ds.page({ title: 'Link vMix', cur: 'more', h1: 'Link vMix', sub: 'Stream bersih per kamera', css, body, script: '(' + vmixApp.toString() + ')();' });

module.exports = { createVmixStore, localIp, page };
