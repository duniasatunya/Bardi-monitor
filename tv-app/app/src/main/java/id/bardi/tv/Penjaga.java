package id.bardi.tv;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Logika penjaga tile IPC Bardi (sama dengan IPC Bardi.exe). Semua dipanggil dari thread utama. */
final class Penjaga {
    static final int BEKU_DETIK = 60, MENYAMBUNG_DETIK = 60, ERROR_TANPA_TOMBOL_DETIK = 5, JEDA_REFRESH_DETIK = 8, SEHAT_DETIK = 5, TELEGRAM_ULANG_MENIT = 2, KIRIM_ULANG_QR_DETIK = 90;

    interface Aksi {
        void refresh(int indeks);
        void tutup(int indeks, String nama, String alasan, Kam k);
        void kabar(String teks, byte[] png);
    }

    static final class Kam {
        String keadaan; long sejak, tutupAt; String kode = ""; int refresh; long lastClick, sehatSejak, kabarAt, ctAt, connSejak, errSejak;
        double ctLast = -1;
    }

    final Map<String, Kam> kam = new LinkedHashMap<>();
    String status = "membuka";   // login | qr | membuka | error
    String halaman = "";
    byte[] qrPng; String qrData = ""; long qrKirimAt; int qrHilang; String qrTerkirimKePusat = "";
    int jumlahTile = 0;

    private void mulaiMasalah(Kam k, String keadaan, long now) {
        if (k.keadaan == null) { k.sejak = now; k.refresh = 0; }
        k.keadaan = keadaan; k.sehatSejak = 0;
    }

    void proses(JSONObject baca, Aksi a) {
        long now = System.currentTimeMillis();
        JSONArray tiles = baca.optJSONArray("tiles");
        boolean hidden = baca.optBoolean("hidden");
        Set<String> ada = new HashSet<>();
        jumlahTile = tiles == null ? 0 : tiles.length();
        if (tiles == null) return;
        for (int n = 0; n < tiles.length(); n++) {
            JSONObject t = tiles.optJSONObject(n); if (t == null) continue;
            String nama = t.optString("nama"); ada.add(nama);
            Kam k = kam.get(nama);
            if (k == null) { k = new Kam(); k.ctAt = now; kam.put(nama, k); }
            boolean err = t.optBoolean("err"), ref = t.optBoolean("ref"), conn = t.optBoolean("conn"), main = t.optBoolean("main");
            double ct = t.isNull("ct") ? -1 : t.optDouble("ct", -1);
            boolean punyaCt = ct >= 0;
            int idx = t.optInt("i"); String kode = t.optString("kode");
            if ((punyaCt && ct != k.ctLast) || hidden) { k.ctLast = ct; k.ctAt = now; }
            boolean bergerak = punyaCt && now - k.ctAt < 4000 && main;
            boolean beku = !err && !conn && punyaCt && now - k.ctAt >= BEKU_DETIK * 1000L;
            k.connSejak = conn ? (k.connSejak != 0 ? k.connSejak : now) : 0;
            k.errSejak = err ? (k.errSejak != 0 ? k.errSejak : now) : 0;

            if (err) {
                mulaiMasalah(k, "error", now); if (!kode.isEmpty()) k.kode = kode;
                if (ref) {
                    if (now - k.lastClick >= JEDA_REFRESH_DETIK * 1000L) {
                        a.refresh(idx); k.lastClick = now; k.refresh++;
                        if (k.refresh == 1 && now - k.kabarAt > TELEGRAM_ULANG_MENIT * 60000L) {
                            k.kabarAt = now;
                            a.kabar("kamera " + nama + " error" + (kode.isEmpty() ? "" : " (kode " + kode + ")") + ", di-refresh otomatis.", null);
                        }
                    }
                } else if (now - k.errSejak >= ERROR_TANPA_TOMBOL_DETIK * 1000L) {
                    a.tutup(idx, nama, "error tanpa tombol refresh", k);
                }
            } else if (beku) {
                mulaiMasalah(k, "beku", now); a.tutup(idx, nama, "video beku " + BEKU_DETIK + " detik", k);
            } else if (k.connSejak != 0 && now - k.connSejak >= MENYAMBUNG_DETIK * 1000L) {
                mulaiMasalah(k, "menyambung", now); a.tutup(idx, nama, "menyambung lebih dari " + MENYAMBUNG_DETIK + " detik", k);
            } else if (k.connSejak != 0 && now - k.connSejak >= 20000L) {
                mulaiMasalah(k, "menyambung", now);
            } else if (bergerak) {
                if (k.keadaan != null) {
                    if (k.sehatSejak == 0) k.sehatSejak = now;
                    if (now - k.sehatSejak >= SEHAT_DETIK * 1000L) { k.keadaan = null; k.sejak = 0; k.kode = ""; k.refresh = 0; k.sehatSejak = 0; }
                }
            }
        }
        for (Iterator<Map.Entry<String, Kam>> it = kam.entrySet().iterator(); it.hasNext();) {
            Map.Entry<String, Kam> e = it.next();
            if (!ada.contains(e.getKey()) && !"ditutup".equals(e.getValue().keadaan)) it.remove();
        }
        if (jumlahTile > 0 && !"qr".equals(status)) status = "login";
    }

    /** Hasil pembacaan QR dari layar. data == null berarti tidak ada QR. */
    void qr(String data, byte[] png, Aksi a) {
        long now = System.currentTimeMillis();
        if (data != null) {
            qrHilang = 0;
            if (!"qr".equals(status)) status = "qr";
            qrPng = png;
            boolean berubah = !data.equals(qrData);
            qrData = data;
            if (qrKirimAt == 0 || (berubah && now - qrKirimAt >= KIRIM_ULANG_QR_DETIK * 1000L)) {
                qrKirimAt = now;
                a.kabar("IPC Bardi logout, harus scan QR. Scan QR ini dengan aplikasi Bardi.", png);
            }
        } else if ("qr".equals(status)) {
            qrHilang++;
            if (qrHilang >= 2) {
                status = "login"; qrPng = null; qrData = ""; qrKirimAt = 0; qrHilang = 0; qrTerkirimKePusat = "";
                a.kabar("IPC Bardi login berhasil.", null);
            }
        }
    }

    JSONArray laporKamera() {
        JSONArray arr = new JSONArray();
        try {
            for (Map.Entry<String, Kam> e : kam.entrySet()) {
                Kam k = e.getValue(); if (k.keadaan == null) continue;
                JSONObject o = new JSONObject();
                o.put("nama", e.getKey()); o.put("keadaan", k.keadaan); o.put("sejak", k.sejak); o.put("kode", k.kode); o.put("refresh", k.refresh);
                arr.put(o);
            }
        } catch (Exception ignore) {}
        return arr;
    }
}
