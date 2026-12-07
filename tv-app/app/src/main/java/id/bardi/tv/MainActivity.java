package id.bardi.tv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.LuminanceSource;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.ResultPoint;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.Collections;
import java.util.EnumMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Bardi TV: layar utama TV (HOME). Urutan saat TV menyala:
 * 1) tunggu Tailscale dan program pusat bisa dihubungi (layar loading), 2) buka mode terakhir.
 * Mode Outdoor = web IPC Bardi (dijaga seperti IPC Bardi.exe: refresh tile error, tutup tile mati, QR ke Telegram).
 * Mode Kamar = halaman multiview program (/multiview?kiosk=1), tanpa halaman lain.
 * Semua dilaporkan ke program pusat (Beranda > Portal Bardi).
 */
public class MainActivity extends Activity {
    static final String VERSI = "tv-1.1";
    static final String URL_OUTDOOR = "https://ipc.bardi.co.id/";
    static final String UA_DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    Konfig kf; Penjaga pj;
    final Handler h = new Handler(Looper.getMainLooper());
    final ExecutorService jar = Executors.newSingleThreadExecutor(), tgEx = Executors.newSingleThreadExecutor(), dec = Executors.newSingleThreadExecutor();
    FrameLayout root, layar; LinearLayout menu; TextView info; WebView web; Kursor kursor;
    Button btnOutdoor, btnKamar, btnAtur;
    String ipcJs = "";

    boolean dalamWeb = false, halamanSiap = false, pusatSiap = false, laporJalan = false, membaca = false, mendekode = false;
    String modeAktif = "", menunggu = null, urlAktif = "", statusDasar = "membuka", halamanInfo = "Di menu";
    long mulaiTunggu, tLapor, tTile, tQr;
    int tahan = 0;
    boolean tgOk = true; String tgError = ""; long tgSejak = 0;

    final Runnable detik = new Runnable() { @Override public void run() { try { tick(); } catch (Throwable ignore) {} h.postDelayed(this, 1000); } };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        WebView.setWebContentsDebuggingEnabled(true);
        kf = new Konfig(this); pj = new Penjaga();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        try (InputStream in = getAssets().open("ipc.js")) {
            ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] bf = new byte[4096]; int n;
            while ((n = in.read(bf)) > 0) o.write(bf, 0, n);
            ipcJs = o.toString("UTF-8");
        } catch (Exception ignore) {}
        root = new FrameLayout(this); root.setBackgroundColor(0xFF0B1220); setContentView(root);
        buatMenu();
        info = new TextView(this); info.setTextColor(Color.WHITE); info.setTextSize(26); info.setGravity(Gravity.CENTER); info.setVisibility(View.GONE);
        root.addView(info, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        terimaIntent(getIntent());
        mulaiAwal();
        h.post(detik);
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); boolean ada = i != null && i.hasExtra("server"); terimaIntent(i); if (ada && web == null) mulaiAwal(); }
    @Override protected void onResume() { super.onResume(); sembunyiBar(); }
    @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f) sembunyiBar(); }
    void sembunyiBar() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    // adb shell am start -n id.bardi.tv/.MainActivity --es server http://100.x.x.x:3000 --es kode KODE --es nama "TV Kamar"
    void terimaIntent(Intent i) {
        if (i == null || !i.hasExtra("server")) return;
        kf.isi(i.getStringExtra("server"), i.getStringExtra("kode"), i.getStringExtra("nama"));
    }
    void mulaiAwal() {
        if (!kf.siap()) { tampilMenu(); tanyaPengaturan(); return; }
        String m = kf.mode();
        if (m.isEmpty()) tampilMenu(); else mulai(m);
    }

    // ---------- menu ----------
    Button tombol(String teks, int warna, int ukuran) {
        Button t = new Button(this);
        t.setText(teks); t.setTextSize(ukuran); t.setAllCaps(false); t.setTextColor(Color.WHITE);
        t.setBackgroundColor(warna); t.setPadding(40, 30, 40, 30); t.setFocusable(true);
        t.setOnFocusChangeListener(new View.OnFocusChangeListener() { @Override public void onFocusChange(View v, boolean f) { v.setScaleX(f ? 1.08f : 1f); v.setScaleY(f ? 1.08f : 1f); v.setAlpha(f ? 1f : 0.75f); } });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, 24, 0, 24); lp.gravity = Gravity.CENTER_HORIZONTAL; t.setLayoutParams(lp);
        return t;
    }
    void buatMenu() {
        menu = new LinearLayout(this); menu.setOrientation(LinearLayout.VERTICAL); menu.setGravity(Gravity.CENTER);
        TextView judul = new TextView(this);
        judul.setText("Pondok Pesantren Daarul Rahman Jakarta\nCCTV"); judul.setTextColor(Color.WHITE); judul.setTextSize(30); judul.setGravity(Gravity.CENTER);
        menu.addView(judul);
        btnOutdoor = tombol("   Mode Outdoor   ", 0xFF1D4ED8, 26);
        btnKamar = tombol("   Mode Kamar   ", 0xFF0F766E, 26);
        btnAtur = tombol("  Pengaturan  ", 0xFF475569, 18);
        btnOutdoor.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { mulai("outdoor"); } });
        btnKamar.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { mulai("kamar"); } });
        btnAtur.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { tanyaPengaturan(); } });
        menu.addView(btnOutdoor); menu.addView(btnKamar); menu.addView(btnAtur);
        root.addView(menu, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }
    void tanyaPengaturan() {
        LinearLayout box = new LinearLayout(this); box.setOrientation(LinearLayout.VERTICAL); box.setPadding(40, 20, 40, 0);
        final EditText s = new EditText(this), k = new EditText(this), n = new EditText(this);
        s.setHint("Alamat program, contoh http://100.x.x.x:3000"); s.setText(kf.server().isEmpty() ? "http://100." : kf.server());
        k.setHint("Kode pasang (dari Beranda > Portal Bardi)"); k.setText(kf.kode());
        n.setHint("Nama TV"); n.setText(kf.nama().equals("TV tanpa nama") ? "" : kf.nama());
        for (EditText e : new EditText[]{s, k, n}) { e.setSingleLine(true); e.setTextSize(20); box.addView(e); }
        new AlertDialog.Builder(this).setTitle("Pengaturan Bardi TV").setView(box)
            .setPositiveButton("Simpan", new android.content.DialogInterface.OnClickListener() { @Override public void onClick(android.content.DialogInterface d, int w) {
                kf.isi(s.getText().toString(), k.getText().toString(), n.getText().toString()); tLapor = 0;
            } }).setNegativeButton("Batal", null).show();
    }
    void tampilMenu() {
        dalamWeb = false; menunggu = null; halamanSiap = false; halamanInfo = "Di menu"; statusDasar = "membuka";
        tutupWeb();
        info.setVisibility(View.GONE); menu.setVisibility(View.VISIBLE);
        ("kamar".equals(kf.mode()) ? btnKamar : btnOutdoor).requestFocus();
        sembunyiBar();
    }
    void tutupWeb() {
        if (layar != null) { root.removeView(layar); layar = null; }
        if (web != null) { try { web.stopLoading(); web.destroy(); } catch (Throwable ignore) {} web = null; }
        kursor = null;
    }

    // ---------- urutan buka ----------
    void mulai(String mode) {
        if (!kf.siap()) { tanyaPengaturan(); return; }
        kf.mode(mode); modeAktif = mode;
        tutupWeb(); dalamWeb = false; halamanSiap = false;
        menu.setVisibility(View.GONE);
        info.setText("Menunggu Tailscale dan program pusat...\n\nTekan Kembali untuk ke menu."); info.setVisibility(View.VISIBLE);
        halamanInfo = "Menunggu Tailscale"; statusDasar = "membuka";
        menunggu = mode; mulaiTunggu = SystemClock.elapsedRealtime(); tLapor = 0;
    }
    void bukaWeb(String mode) {
        info.setVisibility(View.GONE);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true); s.setUseWideViewPort(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (mode.equals("outdoor")) s.setUserAgentString(UA_DESKTOP);
        web.setFocusable(true); web.setFocusableInTouchMode(true);
        CookieManager.getInstance().setAcceptCookie(true); CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                if (v != web) return;
                halamanSiap = true;
                if ("kamar".equals(modeAktif)) { statusDasar = "login"; halamanInfo = "Mode Kamar: multiview"; }
                else { halamanInfo = "Mode Outdoor: IPC Bardi"; }
                v.requestFocus();
            }
            @Override public void onReceivedError(final WebView v, WebResourceRequest r, WebResourceError e) {
                if (v != web || !r.isForMainFrame()) return;
                halamanSiap = false; statusDasar = "error";
                halamanInfo = "Gagal membuka halaman: " + e.getDescription();
                h.postDelayed(new Runnable() { @Override public void run() { if (web == v) { statusDasar = "membuka"; v.loadUrl(urlAktif); } } }, 5000);
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                h.post(new Runnable() { @Override public void run() { if (dalamWeb) { String m = modeAktif; tutupWeb(); bukaWeb(m); } } });
                return true;
            }
        });
        kursor = new Kursor(this); kursor.setVisibility(View.GONE);
        layar = new FrameLayout(this);
        layar.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        layar.addView(kursor, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(layar, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        layar.post(new Runnable() { @Override public void run() { if (kursor != null && layar != null) { kursor.x = layar.getWidth() / 2f; kursor.y = layar.getHeight() / 2f; } } });
        dalamWeb = true; halamanSiap = false; pj = new Penjaga(); statusDasar = "membuka";
        urlAktif = mode.equals("outdoor") ? URL_OUTDOOR : kf.server() + "/multiview?kiosk=1";
        web.loadUrl(urlAktif);
        web.requestFocus();
    }

    // ---------- detak 1 detik ----------
    void tick() {
        long now = SystemClock.elapsedRealtime();
        if (kf.siap() && now - tLapor >= (pusatSiap ? 10000 : 3000)) { tLapor = now; lapor(); }
        if (menunggu != null && web == null && (pusatSiap || ("outdoor".equals(menunggu) && now - mulaiTunggu > 90000))) {
            String m = menunggu; menunggu = null; bukaWeb(m);
        }
        if (dalamWeb && web != null && halamanSiap && "outdoor".equals(modeAktif)) {
            if (now - tTile >= 3000 && !membaca) { tTile = now; baca(); }
            if (now - tQr >= 5000 && !mendekode && (pj.jumlahTile == 0 || "qr".equals(pj.status))) { tQr = now; cekQr(); }
        }
    }

    // ---------- laporan ke program pusat ----------
    String statusLapor() {
        if (!dalamWeb) return "membuka";
        if ("outdoor".equals(modeAktif) && halamanSiap && !"error".equals(statusDasar)) return pj.status;
        return statusDasar;
    }
    void lapor() {
        if (laporJalan) return;
        final String server = kf.server(), kode = kf.kode(), idPc = kf.id();
        final byte[] isi;
        try {
            JSONObject b = new JSONObject();
            b.put("id", idPc); b.put("nama", kf.nama()); b.put("versi", VERSI); b.put("jenis", "tv");
            b.put("status", statusLapor()); b.put("halaman", halamanInfo);
            b.put("kamera", dalamWeb && "outdoor".equals(modeAktif) ? pj.laporKamera() : new org.json.JSONArray());
            JSONObject t = new JSONObject(); t.put("ok", tgOk); t.put("error", tgError); t.put("sejak", tgSejak);
            b.put("telegram", t);
            isi = b.toString().getBytes("UTF-8");
        } catch (Exception e) { return; }
        laporJalan = true;
        jar.execute(new Runnable() { @Override public void run() {
            final Jaring.Hasil r = Jaring.kirim(server + "/agen/lapor", "application/json", isi, kode, idPc, 12000);
            byte[] qrKirim = null; final String qrData;
            // QR yang tampil di Beranda
            synchronized (MainActivity.this) { qrKirim = pj.qrPng; qrData = pj.qrData; }
            boolean qrOk = false;
            if (r.kode == 200 && "qr".equals(pj.status) && qrKirim != null && !qrData.equals(pj.qrTerkirimKePusat)) {
                Jaring.Hasil q = Jaring.kirim(server + "/agen/qr", "image/png", qrKirim, kode, idPc, 20000);
                qrOk = q.kode == 200;
            }
            final boolean qrSudah = qrOk;
            h.post(new Runnable() { @Override public void run() {
                laporJalan = false;
                if (r.kode == 200) {
                    pusatSiap = true;
                    try {
                        JSONObject j = new JSONObject(r.isi);
                        JSONObject tg = j.optJSONObject("telegram");
                        if (tg != null && (!tg.optString("token").equals(kf.tgToken()) || !tg.optString("chat").equals(kf.tgChat()))) { kf.telegram(tg.optString("token"), tg.optString("chat")); tgOk = true; tgError = ""; tgSejak = 0; }
                    } catch (Exception ignore) {}
                    if (qrSudah) pj.qrTerkirimKePusat = qrData;
                } else pusatSiap = false;
            } });
        } });
    }

    void kabar(final String teks, final byte[] png) {
        final String token = kf.tgToken(), chat = kf.tgChat(), pesan = kf.nama() + ": " + teks;
        if (token.isEmpty() || chat.isEmpty()) { tgOk = false; tgError = "Telegram belum diatur di Beranda > Portal Bardi > Pengaturan."; if (tgSejak == 0) tgSejak = System.currentTimeMillis(); return; }
        tgEx.execute(new Runnable() { @Override public void run() {
            final String err = Jaring.telegram(token, chat, pesan, png);
            h.post(new Runnable() { @Override public void run() {
                if (err == null) { tgOk = true; tgError = ""; tgSejak = 0; }
                else { tgOk = false; tgError = err; if (tgSejak == 0) tgSejak = System.currentTimeMillis(); }
            } });
        } });
    }

    // ---------- penjaga IPC Bardi ----------
    final Penjaga.Aksi aksi = new Penjaga.Aksi() {
        @Override public void refresh(int i) { if (web != null) web.evaluateJavascript(ipcJs + ";bmRefresh(" + i + ")", null); }
        @Override public void kabar(String teks, byte[] png) { MainActivity.this.kabar(teks, png); }
        @Override public void tutup(int i, final String nama, final String alasan, final Penjaga.Kam k) {
            final long now = System.currentTimeMillis();
            if (web == null || now - k.tutupAt < 8000) return;
            k.tutupAt = now;
            final WebView w = web;
            w.evaluateJavascript(ipcJs + ";bmTutup1(" + i + ")", new android.webkit.ValueCallback<String>() { @Override public void onReceiveValue(String v) {
                h.postDelayed(new Runnable() { @Override public void run() {
                    if (web != w) return;
                    w.evaluateJavascript(ipcJs + ";bmTutup2()", new android.webkit.ValueCallback<String>() { @Override public void onReceiveValue(String r) {
                        if (r != null && r.contains("ok")) {
                            k.keadaan = "ditutup"; if (k.sejak == 0) k.sejak = System.currentTimeMillis();
                            MainActivity.this.kabar("kamera " + nama + " mati (" + alasan + "), tile-nya ditutup.", null);
                        }
                    } });
                } }, 450);
            } });
        }
    };

    void baca() {
        membaca = true;
        web.evaluateJavascript(ipcJs + ";bmBaca()", new android.webkit.ValueCallback<String>() { @Override public void onReceiveValue(String v) {
            membaca = false;
            if (v == null || v.equals("null")) return;
            try {
                Object o = new JSONTokener(v).nextValue();
                if (o instanceof String) pj.proses(new JSONObject((String) o), aksi);
            } catch (Exception ignore) {}
        } });
    }

    void cekQr() {
        if (web == null || web.getWidth() <= 0) return;
        final Bitmap bm;
        try { bm = Bitmap.createBitmap(web.getWidth(), web.getHeight(), Bitmap.Config.ARGB_8888); web.draw(new Canvas(bm)); }
        catch (Throwable e) { return; }
        mendekode = true;
        dec.execute(new Runnable() { @Override public void run() {
            String data = null; byte[] png = null;
            try {
                int w = bm.getWidth(), hh = bm.getHeight();
                int[] px = new int[w * hh]; bm.getPixels(px, 0, w, 0, 0, w, hh);
                LuminanceSource src = new RGBLuminanceSource(w, hh, px);
                Map<DecodeHintType, Object> hints = new EnumMap<DecodeHintType, Object>(DecodeHintType.class);
                hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
                hints.put(DecodeHintType.POSSIBLE_FORMATS, Collections.singletonList(BarcodeFormat.QR_CODE));
                Result r = null;
                try { r = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src)), hints); } catch (Exception e) { r = null; }
                if (r == null) { try { r = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src.invert())), hints); } catch (Exception e) { r = null; } }
                if (r != null) { data = r.getText(); png = potongQr(bm, r.getResultPoints()); }
            } catch (Throwable ignore) {}
            bm.recycle();
            final String d = data; final byte[] p = png;
            h.post(new Runnable() { @Override public void run() {
                mendekode = false;
                if (!dalamWeb || !"outdoor".equals(modeAktif)) return;
                synchronized (MainActivity.this) { pj.qr(d, p, aksi); }
            } });
        } });
    }
    /** Potong area QR dari tangkapan layar, perbesar, beri bingkai putih (supaya mudah dipindai dari Telegram). */
    byte[] potongQr(Bitmap bm, ResultPoint[] pts) {
        try {
            if (pts == null || pts.length == 0) return null;
            float minX = 1e9f, minY = 1e9f, maxX = -1e9f, maxY = -1e9f;
            for (ResultPoint p : pts) { minX = Math.min(minX, p.getX()); maxX = Math.max(maxX, p.getX()); minY = Math.min(minY, p.getY()); maxY = Math.max(maxY, p.getY()); }
            float d = Math.max(maxX - minX, maxY - minY);
            float pad = d * 0.25f + 8;
            int x0 = Math.max(0, (int) (minX - pad)), y0 = Math.max(0, (int) (minY - pad));
            int x1 = Math.min(bm.getWidth(), (int) (maxX + pad)), y1 = Math.min(bm.getHeight(), (int) (maxY + pad));
            int w = x1 - x0, hh = y1 - y0; if (w < 20 || hh < 20) return null;
            int k = Math.max(1, Math.min(6, Math.round(720f / Math.max(w, hh))));
            int margin = 24 * k, W = w * k + margin * 2, H = hh * k + margin * 2;
            Bitmap out = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(out); c.drawColor(Color.WHITE);
            Paint pt = new Paint(); pt.setFilterBitmap(false);
            c.drawBitmap(bm, new Rect(x0, y0, x1, y1), new Rect(margin, margin, margin + w * k, margin + hh * k), pt);
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            out.compress(Bitmap.CompressFormat.PNG, 100, bo); out.recycle();
            return bo.toByteArray();
        } catch (Throwable e) { return null; }
    }

    // ---------- remote: kursor; keyboard dan mouse USB dipakai langsung ----------
    boolean papanKetik(KeyEvent e) {
        InputDevice d = e.getDevice();
        return d != null && d.getKeyboardType() == InputDevice.KEYBOARD_TYPE_ALPHABETIC;
    }
    void klik() {
        long t = SystemClock.uptimeMillis();
        MotionEvent d = MotionEvent.obtain(t, t, MotionEvent.ACTION_DOWN, kursor.x, kursor.y, 0);
        MotionEvent u = MotionEvent.obtain(t, t + 60, MotionEvent.ACTION_UP, kursor.x, kursor.y, 0);
        d.setSource(InputDevice.SOURCE_TOUCHSCREEN); u.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        web.dispatchTouchEvent(d); web.dispatchTouchEvent(u); d.recycle(); u.recycle();
    }
    @Override public boolean dispatchGenericMotionEvent(MotionEvent e) {
        if (kursor != null && (e.getSource() & InputDevice.SOURCE_MOUSE) == InputDevice.SOURCE_MOUSE) kursor.setVisibility(View.GONE);
        return super.dispatchGenericMotionEvent(e);
    }
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (k == KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == KeyEvent.ACTION_UP && (dalamWeb || menunggu != null)) tampilMenu();
            return true;
        }
        if (!dalamWeb || web == null || kursor == null || papanKetik(e)) return super.dispatchKeyEvent(e);
        boolean arah = k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN || k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT;
        boolean oke = k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER || k == KeyEvent.KEYCODE_NUMPAD_ENTER;
        if (arah && e.getAction() == KeyEvent.ACTION_DOWN) {
            kursor.setVisibility(View.VISIBLE);
            tahan = e.getRepeatCount() == 0 ? 0 : Math.min(tahan + 1, 12);
            int langkah = 14 + tahan * 6;
            int dx = k == KeyEvent.KEYCODE_DPAD_LEFT ? -langkah : k == KeyEvent.KEYCODE_DPAD_RIGHT ? langkah : 0;
            int dy = k == KeyEvent.KEYCODE_DPAD_UP ? -langkah : k == KeyEvent.KEYCODE_DPAD_DOWN ? langkah : 0;
            float nx = kursor.x + dx, ny = kursor.y + dy;
            int w = layar.getWidth(), hh = layar.getHeight();
            if (ny > hh - 4) { ny = hh - 4; web.scrollBy(0, langkah * 2); } else if (ny < 4) { ny = 4; web.scrollBy(0, -langkah * 2); }
            if (nx > w - 4) { nx = w - 4; web.scrollBy(langkah * 2, 0); } else if (nx < 4) { nx = 4; web.scrollBy(-langkah * 2, 0); }
            kursor.x = nx; kursor.y = ny; kursor.invalidate();
            return true;
        }
        if (arah) return true;
        if (oke) { if (e.getAction() == KeyEvent.ACTION_UP) { kursor.setVisibility(View.VISIBLE); klik(); } return true; }
        return super.dispatchKeyEvent(e);
    }
    @Override public void onBackPressed() { /* layar utama: tidak keluar */ }
    @Override protected void onDestroy() { h.removeCallbacksAndMessages(null); super.onDestroy(); }
}
