package id.bardi.tv;

import android.content.Context;
import android.content.SharedPreferences;
import java.security.SecureRandom;

/** Pengaturan yang disimpan: alamat program pusat, kode pasang, nama TV, Telegram, mode terakhir. */
final class Konfig {
    private final SharedPreferences sp;
    Konfig(Context c) { sp = c.getSharedPreferences("bardi-tv", Context.MODE_PRIVATE); }

    String server() { return sp.getString("server", ""); }
    String kode() { return sp.getString("kode", ""); }
    String nama() { String n = sp.getString("nama", ""); return n.isEmpty() ? "TV tanpa nama" : n; }
    String tgToken() { return sp.getString("tgToken", ""); }
    String tgChat() { return sp.getString("tgChat", ""); }
    String mode() { return sp.getString("mode", ""); }
    boolean siap() { return !server().isEmpty() && !kode().isEmpty(); }

    void isi(String server, String kode, String nama) {
        SharedPreferences.Editor e = sp.edit();
        if (server != null && !server.trim().isEmpty()) {
            String s = server.trim();
            if (!s.startsWith("http")) s = "http://" + s;
            while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
            e.putString("server", s);
        }
        if (kode != null && !kode.trim().isEmpty()) e.putString("kode", kode.trim());
        if (nama != null && !nama.trim().isEmpty()) e.putString("nama", nama.trim());
        e.apply();
    }
    void telegram(String token, String chat) { sp.edit().putString("tgToken", token).putString("tgChat", chat).apply(); }
    void mode(String m) { sp.edit().putString("mode", m).apply(); }

    String id() {
        String id = sp.getString("id", "");
        if (!id.matches("[0-9a-f]{16}")) {
            byte[] b = new byte[8]; new SecureRandom().nextBytes(b);
            StringBuilder sb = new StringBuilder();
            for (byte x : b) sb.append(String.format("%02x", x & 0xff));
            id = sb.toString();
            sp.edit().putString("id", id).apply();
        }
        return id;
    }
}
