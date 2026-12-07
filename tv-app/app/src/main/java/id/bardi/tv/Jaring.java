package id.bardi.tv;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Panggilan HTTP sederhana ke program pusat dan ke Telegram. Selalu dipanggil dari thread latar. */
final class Jaring {
    static final class Hasil {
        final int kode; final String isi;
        Hasil(int k, String i) { kode = k; isi = i; }
    }

    static Hasil kirim(String alamat, String tipe, byte[] isi, String kodePasang, String idPc, int timeoutMs) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(alamat).openConnection();
            c.setConnectTimeout(timeoutMs); c.setReadTimeout(timeoutMs);
            c.setRequestMethod("POST"); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", tipe);
            if (kodePasang != null) c.setRequestProperty("X-Kode", kodePasang);
            if (idPc != null) c.setRequestProperty("X-Id", idPc);
            OutputStream o = c.getOutputStream(); o.write(isi); o.flush(); o.close();
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            String s = "";
            if (in != null) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] b = new byte[4096]; int n;
                while ((n = in.read(b)) > 0) bo.write(b, 0, n);
                in.close(); s = bo.toString("UTF-8");
            }
            return new Hasil(code, s);
        } catch (Exception e) {
            return new Hasil(-1, String.valueOf(e.getMessage()));
        } finally { if (c != null) c.disconnect(); }
    }

    /** Telegram sendMessage, atau sendPhoto kalau png tidak null. Mengembalikan null kalau berhasil, selain itu pesan error. */
    static String telegram(String token, String chat, String teks, byte[] png) {
        try {
            String b = "----bardi" + System.nanoTime();
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            tulisBagian(o, b, "chat_id", chat);
            if (png != null) {
                tulisBagian(o, b, "caption", teks);
                o.write(("--" + b + "\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"qr-login.png\"\r\nContent-Type: image/png\r\n\r\n").getBytes("UTF-8"));
                o.write(png); o.write("\r\n".getBytes("UTF-8"));
            } else tulisBagian(o, b, "text", teks);
            o.write(("--" + b + "--\r\n").getBytes("UTF-8"));
            String url = "https://api.telegram.org/bot" + token + "/" + (png != null ? "sendPhoto" : "sendMessage");
            Hasil h = kirim(url, "multipart/form-data; boundary=" + b, o.toByteArray(), null, null, 30000);
            if (h.kode == 200) return null;
            return "Telegram gagal (" + h.kode + ")";
        } catch (Exception e) { return "Telegram gagal: " + e.getMessage(); }
    }
    private static void tulisBagian(ByteArrayOutputStream o, String b, String nama, String nilai) throws Exception {
        o.write(("--" + b + "\r\nContent-Disposition: form-data; name=\"" + nama + "\"\r\n\r\n" + nilai + "\r\n").getBytes("UTF-8"));
    }
}
