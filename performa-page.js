// Halaman "Performa PC": tampilan seperti tab Performa di Task Manager Windows (CPU, Memori, Disk, Ethernet, GPU).
// Hanya tampilan. Data dari /api/performa (sys-stats.js). Skrip browser ditulis sebagai fungsi biasa lalu diubah jadi teks (toString).
'use strict';
const { ds } = require('./ui-kit');

const css = `
.pf{display:grid;grid-template-columns:272px minmax(0,1fr);gap:16px;align-items:start;padding-bottom:16px}
.pfl{display:flex;flex-direction:column;gap:6px;position:sticky;top:12px}
.pfi{display:flex;align-items:center;gap:12px;width:100%;text-align:left;border:0;border-left:4px solid transparent;border-radius:14px;background:var(--surface);padding:10px 12px;cursor:pointer;color:var(--tx);box-shadow:var(--sh1);font:inherit}
.pfi:hover{background:var(--surface-2)}
.pfi[aria-pressed=true]{background:var(--brand-t);border-left-color:var(--c,var(--brand-ink))}
.pfi canvas{width:64px;height:44px;flex:none;border-radius:6px;border:1px solid var(--c,var(--line));background:var(--surface)}
.pfi .tx{min-width:0;display:flex;flex-direction:column;gap:2px}
.pfi .t1{font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pfi .t2{font-size:12px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pfd{background:var(--surface);border-radius:var(--r-card);padding:20px 22px;box-shadow:var(--sh1),var(--sh2);min-width:0;display:flex;flex-direction:column;gap:14px}
.pfh{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
.pfh h2{margin:0;font-size:1.6rem;font-weight:600}
.pfh .nm{color:var(--mut);font-size:14px;text-align:right;min-width:0;overflow:hidden;text-overflow:ellipsis}
.pfcap{display:flex;justify-content:space-between;color:var(--mut);font-size:12px;margin-bottom:4px}
.pfg{display:block;width:100%;border:1px solid var(--c,var(--line));background:var(--surface);border-radius:4px}
.pfg.big{height:240px}.pfg.mid{height:130px}.pfg.sm{height:96px}
.pfgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:8px}
.pfgrid .pfg{height:76px}
.pfgrid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.pfseg{display:inline-flex;gap:4px;padding:3px;background:var(--surface-2);border-radius:999px;align-self:flex-start}
.pfseg button{border:0;background:none;color:var(--mut);font:inherit;font-size:13px;font-weight:600;padding:6px 14px;border-radius:999px;cursor:pointer}
.pfseg button[aria-pressed=true]{background:var(--surface);color:var(--tx);box-shadow:var(--sh1)}
.pfst{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px 28px;align-items:start}
.pfkv{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,max-content));gap:14px 26px}
.pfkv .k{color:var(--mut);font-size:12px}
.pfkv .v{font-size:1.5rem;line-height:1.15;font-weight:600;font-variant-numeric:tabular-nums}
.pfkv .v.s{font-size:1.05rem}
.pfinfo{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 14px;font-size:13px;align-content:start}
.pfinfo .k{color:var(--mut)}.pfinfo .v{font-variant-numeric:tabular-nums;word-break:break-word}
.pfbar{display:flex;height:26px;border:1px solid var(--c,var(--line));border-radius:4px;overflow:hidden;background:var(--surface)}
.pfbar i{display:block;height:100%}
.pfleg{display:flex;gap:14px;flex-wrap:wrap;color:var(--mut);font-size:12px;margin-top:4px}
.pfleg b{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.pfw{border-radius:14px;background:var(--warn-t);color:var(--warn-ink);padding:10px 14px;font-size:13px;margin-bottom:12px}
.pfn{color:var(--mut);font-size:12px;margin-top:2px}
.pfe{padding:40px 10px;text-align:center;color:var(--mut)}
@media (max-width:899px){
  .pf{grid-template-columns:minmax(0,1fr)}
  .pfl{position:static;flex-direction:row;overflow-x:auto;padding-bottom:4px;gap:8px}
  .pfi{flex:none;width:210px}
  .pfd{padding:16px}
  .pfst{grid-template-columns:minmax(0,1fr)}
  .pfgrid2{grid-template-columns:minmax(0,1fr)}
  .pfg.big{height:190px}
}
`;

const body = `
<div id="pfw"></div>
<section class="pf" aria-label="Performa PC">
<nav class="pfl" id="pfl" aria-label="Sumber daya"></nav>
<div class="pfd" id="pfd"><div class="pfe">Mengambil data dari PC...</div></div>
</section>
<p class="pfn">Data diperbarui tiap detik, hanya saat halaman ini terbuka. Grafik menampilkan 60 detik terakhir.</p>`;

function perfApp() {
  var $ = function (i) { return document.getElementById(i); };
  var esc = DS.esc;
  var COL = { cpu: '#117DBB', mem: '#8B12AE', disk: '#4DA600', net: '#A74F01', gpu: '#1F7AA5' };
  var sel = 'cpu', cpuMode = 'all', D = null, listKey = '', detKey = '';

  // ---------- format ----------
  function nf(n, d) { return Number(n).toLocaleString('id-ID', { minimumFractionDigits: d || 0, maximumFractionDigits: d == null ? 0 : d }); }
  function bytes(n) {
    n = Number(n) || 0; var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return nf(n, i === 0 ? 0 : (n >= 100 ? 0 : (n >= 10 ? 1 : 2))) + ' ' + u[i];
  }
  function rate(n) { return bytes(n) + '/dtk'; }
  function bits(bps) { // bps = bit per detik
    bps = Number(bps) || 0; var u = ['bps', 'Kbps', 'Mbps', 'Gbps'], i = 0;
    while (bps >= 1000 && i < u.length - 1) { bps /= 1000; i++; }
    return nf(bps, bps >= 100 || i === 0 ? 0 : 1) + ' ' + u[i];
  }
  function pct(n) { return nf(n, n >= 10 ? 0 : 1) + '%'; }
  function ghz(mhz) { return mhz ? nf(mhz / 1000, 2) + ' GHz' : '-'; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function upt(s) { s = Math.floor(s || 0); var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return d + ':' + pad(h) + ':' + pad(m) + ':' + pad(x); }
  function memType(t) { return ({ 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 34: 'DDR5', 29: 'LPDDR3', 30: 'LPDDR4', 35: 'LPDDR5' })[t] || '-'; }

  // ---------- grafik ----------
  function niceMax(m, floor) {
    m = Math.max(m, floor || 1); var p = Math.pow(10, Math.floor(Math.log(m) / Math.LN10)), f = m / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  function graph(cv, series, o) {
    if (!cv) return; o = o || {};
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    var W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var max = o.max;
    if (!max) { var m = 0; series.forEach(function (s) { s.d.forEach(function (v) { if (v != null && v > m) m = v; }); }); max = niceMax(m * 1.05, o.floor || 1); }
    g.lineWidth = 1; g.strokeStyle = 'rgba(127,127,127,.22)'; g.beginPath();
    var i, x, y;
    for (i = 1; i < 10; i++) { x = Math.round(w * i / 10) + .5; g.moveTo(x, 0); g.lineTo(x, h); }
    for (i = 1; i < 5; i++) { y = Math.round(h * i / 5) + .5; g.moveTo(0, y); g.lineTo(w, y); }
    g.stroke();
    series.forEach(function (s) {
      var d = s.d, n = d.length; if (n < 2) return;
      var pts = []; for (i = 0; i < n; i++) { if (d[i] == null) continue; pts.push([w * i / (n - 1), h - 1 - Math.min(1, d[i] / max) * (h - 2)]); }
      if (!pts.length) return;
      if (s.fill !== false && !s.dash) {
        g.beginPath(); g.moveTo(pts[0][0], h); pts.forEach(function (p) { g.lineTo(p[0], p[1]); }); g.lineTo(pts[pts.length - 1][0], h); g.closePath();
        g.fillStyle = s.c + '30'; g.fill();
      }
      g.beginPath(); pts.forEach(function (p, k) { if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      g.strokeStyle = s.c; g.lineWidth = o.thin ? 1.2 : 1.8; g.setLineDash(s.dash ? [5, 3] : []); g.stroke(); g.setLineDash([]);
    });
    return max;
  }
  function gbox(id, cls, color) { return '<canvas class="pfg ' + cls + '" id="' + id + '" style="--c:' + color + '"></canvas>'; }
  function cap(l, r, idr) { return '<div class="pfcap"><span>' + l + '</span><span' + (idr ? ' id="' + idr + '"' : '') + '>' + (r || '') + '</span></div>'; }
  function kv(k, id, small) { return '<div><div class="k">' + k + '</div><div class="v' + (small ? ' s' : '') + '" id="' + id + '">-</div></div>'; }
  function info(rows) { return '<div class="pfinfo">' + rows.map(function (r) { return '<span class="k">' + r[0] + '</span><span class="v" id="' + r[1] + '">-</span>'; }).join('') + '</div>'; }
  function setT(id, t) { var e = $(id); if (e && e.textContent !== t) e.textContent = t; }
  function diskLabel(dk) { var m = String(dk.name).match(/^(\d+)\s*(.*)$/); return m ? 'Disk ' + m[1] + (m[2] ? ' (' + m[2].trim().split(' ').join(' ') + ')' : '') : String(dk.name); }

  // ---------- daftar kiri ----------
  function items(d) {
    var L = [{ k: 'cpu', t: 'CPU', c: COL.cpu }, { k: 'mem', t: 'Memori', c: COL.mem }];
    (d.disks || []).forEach(function (x) { L.push({ k: 'd:' + x.name, t: diskLabel(x), c: COL.disk }); });
    (d.nics || []).forEach(function (x) { L.push({ k: 'n:' + x.name, t: x.name, c: COL.net }); });
    L.push({ k: 'gpu', t: 'GPU', c: COL.gpu });
    return L;
  }
  function find(arr, nm) { for (var i = 0; i < arr.length; i++) if (arr[i].name === nm) return arr[i]; return null; }
  function sub(d, k) {
    if (k === 'cpu') return pct(d.cpu.util) + '  ' + ghz(d.cpu.mhz);
    if (k === 'mem') return bytes(d.mem.used) + ' / ' + bytes(d.mem.total) + ' (' + nf(d.mem.pct) + '%)';
    if (k === 'gpu') return (d.gpu.present ? (d.gpu.name ? d.gpu.name + '  ' : '') + pct(d.gpu.util) : 'Tidak terdeteksi');
    if (k.indexOf('d:') === 0) { var x = find(d.disks, k.slice(2)); return x ? (x.media ? x.media + '  ' : '') + pct(x.active) : ''; }
    var n = find(d.nics, k.slice(2)); return n ? (n.up ? 'K: ' + bits(n.tx * 8) + '  T: ' + bits(n.rx * 8) : 'Terputus') : '';
  }
  function miniSeries(d, k) {
    if (k === 'cpu') return [{ d: d.cpu.hist, c: COL.cpu }];
    if (k === 'mem') return [{ d: d.mem.hist, c: COL.mem }];
    if (k === 'gpu') return d.gpu.present ? [{ d: d.gpu.hist, c: COL.gpu }] : [];
    if (k.indexOf('d:') === 0) { var x = find(d.disks, k.slice(2)); return x ? [{ d: x.hist, c: COL.disk }] : []; }
    var n = find(d.nics, k.slice(2)); return n ? [{ d: n.hr, c: COL.net }, { d: n.ht, c: COL.net, dash: true }] : [];
  }
  function drawList(d) {
    var L = items(d), key = L.map(function (x) { return x.k; }).join('|');
    if (key !== listKey) {
      listKey = key;
      $('pfl').innerHTML = L.map(function (x) {
        return '<button class="pfi" type="button" data-k="' + esc(x.k) + '" style="--c:' + x.c + '" aria-pressed="' + (x.k === sel) + '"><canvas></canvas><span class="tx"><span class="t1">' + esc(x.t) + '</span><span class="t2"></span></span></button>';
      }).join('');
    }
    var bs = $('pfl').children;
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i], k = b.getAttribute('data-k');
      b.setAttribute('aria-pressed', k === sel ? 'true' : 'false');
      var t2 = b.querySelector('.t2'), s = sub(d, k); if (t2.textContent !== s) t2.textContent = s;
      var ms = miniSeries(d, k), mx = (k.indexOf('n:') === 0) ? 0 : 100;
      graph(b.querySelector('canvas'), ms, { max: mx || undefined, floor: 125000, thin: true });
    }
  }

  // ---------- panel kanan ----------
  function build(d) {
    var h = '';
    if (sel === 'cpu') {
      h += '<div class="pfh"><h2>CPU</h2><span class="nm">' + esc(d.cpu.name) + '</span></div>';
      h += '<div class="pfseg" role="group" aria-label="Tampilan grafik"><button type="button" data-m="all" aria-pressed="' + (cpuMode === 'all') + '">Keseluruhan</button><button type="button" data-m="cores" aria-pressed="' + (cpuMode === 'cores') + '">Prosesor logis</button></div>';
      h += cap('% Pemakaian selama 60 detik', '100%');
      if (cpuMode === 'all') h += gbox('gMain', 'big', COL.cpu);
      else h += '<div class="pfgrid" id="cores">' + d.cpu.coreHist.map(function (_, i) { return gbox('core' + i, 'sm', COL.cpu); }).join('') + '</div>';
      h += '<div class="pfst"><div class="pfkv">' + kv('Pemakaian', 'v1') + kv('Kecepatan', 'v2') + kv('Proses', 'v3') + kv('Thread', 'v4') + kv('Waktu aktif', 'v5', 1) + kv('ffmpeg berjalan', 'v6') + '</div>'
        + info([['Kecepatan dasar:', 'i1'], ['Soket:', 'i2'], ['Inti:', 'i3'], ['Prosesor logis:', 'i4'], ['Cache L2:', 'i5'], ['Cache L3:', 'i6']]) + '</div>';
    } else if (sel === 'mem') {
      h += '<div class="pfh"><h2>Memori</h2><span class="nm" id="nm">-</span></div>';
      h += cap('Penggunaan memori', '', 'mtot') + gbox('gMain', 'big', COL.mem);
      h += cap('Komposisi memori') + '<div class="pfbar" style="--c:' + COL.mem + '" id="mbar"></div><div class="pfleg"><span><b style="background:' + COL.mem + '"></b>Digunakan</span><span><b style="background:' + COL.mem + '55"></b>Cache (bisa dipakai ulang)</span><span><b style="background:transparent;border:1px solid ' + COL.mem + '"></b>Tersedia</span></div>';
      h += '<div class="pfst"><div class="pfkv">' + kv('Digunakan', 'v1') + kv('Tersedia', 'v2') + kv('Dikomit', 'v3', 1) + kv('Cache', 'v4') + kv('Pool paged', 'v5', 1) + kv('Pool non-paged', 'v6', 1) + '</div>'
        + info([['Kecepatan:', 'i1'], ['Slot digunakan:', 'i2'], ['Jenis:', 'i3']]) + '</div>';
    } else if (sel.indexOf('d:') === 0) {
      h += '<div class="pfh"><h2 id="dt">Disk</h2><span class="nm" id="nm">-</span></div>';
      h += cap('Waktu aktif', '100%') + gbox('gMain', 'mid', COL.disk);
      h += cap('Kecepatan transfer disk (garis putus-putus = tulis)', '', 'dmax') + gbox('g2', 'mid', COL.disk);
      h += '<div class="pfst"><div class="pfkv">' + kv('Waktu aktif', 'v1') + kv('Baca', 'v2', 1) + kv('Tulis', 'v3', 1) + kv('Antrean', 'v4') + kv('Operasi/dtk', 'v5') + '</div>'
        + info([['Kapasitas:', 'i1'], ['Jenis:', 'i2'], ['Drive:', 'i3']]) + '</div>';
    } else if (sel.indexOf('n:') === 0) {
      h += '<div class="pfh"><h2 id="dt">Ethernet</h2><span class="nm" id="nm">-</span></div>';
      h += cap('Throughput (garis putus-putus = kirim)', '', 'dmax') + gbox('gMain', 'big', COL.net);
      h += '<div class="pfst"><div class="pfkv">' + kv('Kirim', 'v1', 1) + kv('Terima', 'v2', 1) + '</div>'
        + info([['Kecepatan link:', 'i1'], ['Status:', 'i2'], ['Alamat IPv4:', 'i3'], ['Alamat MAC:', 'i4']]) + '</div>';
    } else {
      h += '<div class="pfh"><h2>GPU</h2><span class="nm" id="nm">-</span></div>';
      if (!d.gpu.present) h += '<div class="pfe">GPU tidak terdeteksi. Di PC dengan kartu NVIDIA, driver NVIDIA harus terpasang (nvidia-smi). ' + (d.win ? '' : 'Halaman ini sedang dilihat dari bukan Windows.') + '</div>';
      else {
        h += '<div class="pfgrid2"><div>' + cap('Utilisasi GPU', '100%') + gbox('g1', 'mid', COL.gpu) + '</div><div>' + cap('Memori GPU', '', 'gmc') + gbox('g2', 'mid', COL.gpu) + '</div>'
          + '<div>' + cap('Video Decode (NVDEC)', '100%') + gbox('g3', 'mid', COL.gpu) + '</div><div>' + cap('Video Encode (NVENC)', '100%') + gbox('g4', 'mid', COL.gpu) + '</div></div>';
        h += '<div class="pfst"><div class="pfkv">' + kv('Utilisasi', 'v1') + kv('Memori GPU', 'v2', 1) + kv('Suhu', 'v3') + kv('Daya', 'v4', 1) + '</div>'
          + info([['Decode:', 'i1'], ['Encode:', 'i2'], ['Clock GPU:', 'i3'], ['Clock memori:', 'i4'], ['Kipas:', 'i5'], ['Sumber data:', 'i6']]) + '</div>';
      }
    }
    return h;
  }
  function update(d) {
    var x, n, i;
    if (sel === 'cpu') {
      var c = d.cpu;
      if (cpuMode === 'all') graph($('gMain'), [{ d: c.hist, c: COL.cpu }], { max: 100 });
      else c.coreHist.forEach(function (h, i2) { graph($('core' + i2), [{ d: h, c: COL.cpu }], { max: 100, thin: true }); });
      setT('v1', pct(c.util)); setT('v2', ghz(c.mhz)); setT('v3', c.procs ? nf(c.procs) : '-'); setT('v4', c.threadsNow ? nf(c.threadsNow) : '-'); setT('v5', upt(d.up)); setT('v6', c.ffmpeg == null ? '-' : String(c.ffmpeg));
      setT('i1', ghz(c.baseMhz)); setT('i2', c.socket || '-'); setT('i3', c.cores ? String(c.cores) : '-'); setT('i4', String(c.threads)); setT('i5', c.l2 ? nf(c.l2 / 1024, 1) + ' MB' : '-'); setT('i6', c.l3 ? nf(c.l3 / 1024, 0) + ' MB' : '-');
    } else if (sel === 'mem') {
      var m = d.mem;
      graph($('gMain'), [{ d: m.hist, c: COL.mem }], { max: 100 });
      setT('mtot', bytes(m.total)); setT('nm', bytes(m.total) + (m.type ? ' ' + memType(m.type) : ''));
      var cached = Math.min(m.cached || 0, m.avail), p1 = m.total ? m.used / m.total * 100 : 0, p2 = m.total ? cached / m.total * 100 : 0;
      var bar = '<i style="width:' + p1 + '%;background:' + COL.mem + '"></i><i style="width:' + p2 + '%;background:' + COL.mem + '55"></i>';
      if ($('mbar').getAttribute('data-h') !== bar) { $('mbar').innerHTML = bar; $('mbar').setAttribute('data-h', bar); }
      setT('v1', bytes(m.used) + ' (' + nf(m.pct) + '%)'); setT('v2', bytes(m.avail)); setT('v3', m.commit ? bytes(m.commit) + ' / ' + bytes(m.commitLimit) : '-'); setT('v4', m.cached ? bytes(m.cached) : '-'); setT('v5', m.paged ? bytes(m.paged) : '-'); setT('v6', m.nonpaged ? bytes(m.nonpaged) : '-');
      setT('i1', m.speed ? nf(m.speed) + ' MHz' : '-'); setT('i2', m.slots ? m.usedSlots + ' dari ' + m.slots : (m.usedSlots ? String(m.usedSlots) : '-')); setT('i3', memType(m.type));
    } else if (sel.indexOf('d:') === 0) {
      x = find(d.disks, sel.slice(2)); if (!x) { setT('nm', 'Disk tidak ditemukan'); return; }
      setT('dt', diskLabel(x)); setT('nm', x.model || '');
      graph($('gMain'), [{ d: x.hist, c: COL.disk }], { max: 100 });
      var mx = graph($('g2'), [{ d: x.hr, c: COL.disk }, { d: x.hw, c: COL.disk, dash: true }], { floor: 1048576 });
      setT('dmax', mx ? bytes(mx) + '/dtk' : '');
      setT('v1', pct(x.active)); setT('v2', rate(x.read)); setT('v3', rate(x.write)); setT('v4', nf(x.q, 1)); setT('v5', nf(x.iops));
      setT('i1', x.size ? bytes(x.size) : (x.vols.length ? bytes(x.vols.reduce(function (a, v) { return a + v.size; }, 0)) : '-')); setT('i2', x.media || '-');
      setT('i3', x.vols.length ? x.vols.map(function (v) { return v.id + ' ' + bytes(v.free) + ' kosong dari ' + bytes(v.size); }).join('; ') : '-');
    } else if (sel.indexOf('n:') === 0) {
      n = find(d.nics, sel.slice(2)); if (!n) { setT('nm', 'Adaptor tidak ditemukan'); return; }
      setT('dt', n.name); setT('nm', n.desc);
      var mx2 = graph($('gMain'), [{ d: n.hr, c: COL.net }, { d: n.ht, c: COL.net, dash: true }], { floor: 125000 });
      setT('dmax', mx2 ? bits(mx2 * 8) : '');
      setT('v1', bits(n.tx * 8)); setT('v2', bits(n.rx * 8));
      setT('i1', n.speed ? bits(n.speed) : '-'); setT('i2', n.up ? 'Tersambung' : 'Terputus'); setT('i3', n.ip || '-'); setT('i4', n.mac || '-');
    } else {
      var g = d.gpu; setT('nm', g.name || ''); if (!g.present) return;
      graph($('g1'), [{ d: g.hist, c: COL.gpu }], { max: 100 }); graph($('g2'), [{ d: g.histMem, c: COL.gpu }], { max: 100 });
      graph($('g3'), [{ d: g.histDec, c: COL.gpu }], { max: 100 }); graph($('g4'), [{ d: g.histEnc, c: COL.gpu }], { max: 100 });
      var mem = g.memTotal ? bytes(g.memUsed) + ' / ' + bytes(g.memTotal) : (g.memUsed ? bytes(g.memUsed) : '-');
      setT('gmc', g.memTotal ? bytes(g.memTotal) : '');
      setT('v1', pct(g.util)); setT('v2', mem); setT('v3', g.temp == null ? '-' : nf(g.temp) + ' °C'); setT('v4', g.power == null ? '-' : nf(g.power) + (g.powerLimit ? ' / ' + nf(g.powerLimit) : '') + ' W');
      setT('i1', g.dec == null ? '-' : pct(g.dec)); setT('i2', g.enc == null ? '-' : pct(g.enc)); setT('i3', g.clock == null ? '-' : nf(g.clock) + ' MHz'); setT('i4', g.memClock == null ? '-' : nf(g.memClock) + ' MHz'); setT('i5', g.fan == null ? '-' : nf(g.fan) + '%');
      setT('i6', g.src === 'nvidia-smi' ? 'nvidia-smi (NVIDIA)' : 'Windows (perkiraan)');
    }
  }
  function draw(d) {
    if (d.wait) return;
    var ws = (d.warn || []).map(function (w) { return '<div class="pfw">' + esc(w) + '</div>'; }).join('');
    if ($('pfw').getAttribute('data-h') !== ws) { $('pfw').innerHTML = ws; $('pfw').setAttribute('data-h', ws); }
    var L = items(d), ok = false; L.forEach(function (x) { if (x.k === sel) ok = true; }); if (!ok) sel = 'cpu';
    drawList(d);
    var key = sel + '|' + cpuMode + '|' + (sel === 'cpu' ? d.cpu.coreHist.length : '') + '|' + (sel === 'gpu' ? d.gpu.present : '');
    if (key !== detKey) { detKey = key; $('pfd').innerHTML = build(d); }
    update(d);
  }

  $('pfl').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-k]') : null; if (!b) return;
    sel = b.getAttribute('data-k'); if (D) draw(D);
  });
  $('pfd').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-m]') : null; if (!b) return;
    cpuMode = b.getAttribute('data-m'); if (D) draw(D);
  });
  window.addEventListener('resize', function () { if (D) draw(D); });

  DS.poll({ name: 'performa', url: '/api/performa', ms: 1000, cache: false, onData: function (d) { D = d; draw(d); } });
  DS.initShell({});
}

const page = () => ds.page({
  title: 'Performa PC', cur: 'more', h1: 'Performa PC', sub: 'CPU, memori, disk, jaringan, GPU',
  css, body, script: '(' + perfApp.toString() + ')();',
});

module.exports = { page };
