// Dijalankan di dalam halaman IPC Bardi (WebView). Sama dengan logika IPC Bardi.exe di PC.
(function () {
  var SEL = {
    tile: '[class*="gridShow_common-grid-item"]',
    name: '[class*="device-name"]',
    err: '[class*="error-show"]',
    errCode: '[class*="error-code"]',
    menuItem: '[class*="videoClosed_common-item"]'
  };
  var RE = /^(refresh|retry|coba lagi|muat ulang|reload)$/i;
  function klik(el, tombol) {
    var r = el.getBoundingClientRect();
    var o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: tombol || 0 };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(function (t) {
      try { el.dispatchEvent(t.indexOf('pointer') === 0 ? new PointerEvent(t, o) : new MouseEvent(t, o)); } catch (e) {}
    });
    if (tombol === 2) { el.dispatchEvent(new MouseEvent('contextmenu', o)); } else { el.dispatchEvent(new MouseEvent('click', o)); }
  }
  window.bmBaca = function () {
    var out = [];
    document.querySelectorAll('[data-bm-tile]').forEach(function (e) { e.removeAttribute('data-bm-tile'); });
    document.querySelectorAll('[data-bm-ref]').forEach(function (e) { e.removeAttribute('data-bm-ref'); });
    var tiles = document.querySelectorAll(SEL.tile);
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      var nm = t.querySelector(SEL.name); if (!nm) continue;
      t.setAttribute('data-bm-tile', String(i));
      var v = t.querySelector('video');
      var err = !!t.querySelector(SEL.err);
      var ref = null;
      var els = t.querySelectorAll('button, a, span, div, p');
      for (var j = 0; j < els.length; j++) {
        var el = els[j];
        if (el.children.length > 1) continue;
        var tx = (el.innerText || el.textContent || '').trim();
        if (!tx || tx.length > 20 || !RE.test(tx)) continue;
        var r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
        ref = el.closest('button') || el; break;
      }
      if (ref) ref.setAttribute('data-bm-ref', String(i));
      var ec = t.querySelector(SEL.errCode);
      var m = ec ? ((ec.textContent || '').match(/\d+/) || [''])[0] : '';
      out.push({
        i: i, nama: (nm.innerText || '').trim(), err: err, ref: !!ref,
        conn: /connecting video/i.test(t.innerText || ''),
        ct: v ? v.currentTime : null, main: v ? (!v.paused && v.readyState >= 2) : false,
        kode: err ? m : ''
      });
    }
    return JSON.stringify({ tiles: out, hidden: document.hidden });
  };
  window.bmRefresh = function (i) {
    var e = document.querySelector('[data-bm-ref="' + i + '"]');
    if (!e) return '0';
    klik(e, 0); return '1';
  };
  // Tutup tile: klik kanan di tile, lalu (setelah menu muncul) klik "Close". Hanya yang persis "Close", bukan "Close All".
  window.bmTutup1 = function (i) {
    var t = document.querySelector('[data-bm-tile="' + i + '"]');
    if (!t) return '0';
    klik(t, 2); return '1';
  };
  window.bmTutup2 = function () {
    var items = document.querySelectorAll(SEL.menuItem), hit = [];
    for (var k = 0; k < items.length; k++) { if (/^\s*(Close|Tutup)\s*$/.test(items[k].textContent || '')) hit.push(items[k]); }
    if (hit.length !== 1) { try { document.body.click(); } catch (e) {} return 'n' + hit.length; }
    klik(hit[0], 0); return 'ok';
  };
})();
