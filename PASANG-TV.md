# Bardi TV untuk Realme TV (Android TV 9)

Belum pernah dicoba di TV asli. Kerjakan urut, dan kabari kalau ada yang macet.

## A. Perbarui program di PC LIVE
Pakai zip `upload-portal-bardi.zip` lewat **Papan klip > Update dari folder**. Isinya: halaman multiview mode TV (`/multiview?kiosk=1`), tampilan TV di Beranda, dan tombol perintah TV.

## B. Bangun APK
Unggah isi folder `upload-tv` (folder `tv-app` dan `.github`) ke repo. Buka **Actions > Build Bardi TV > Run workflow**. Setelah hijau, unduh `Bardi-TV-APK` (isinya `app-debug.apk`).

## C. Pasang di TV (ADB)
```
adb connect IP-TV:5555
adb install app-debug.apk
```
Lalu ambil perintah isian dari **Beranda > Portal Bardi > Pengaturan > Perintah ADB untuk TV** (alamat program = alamat Tailscale PC LIVE). Jalankan satu baris itu. Hasilnya: alamat program, kode pasang, dan nama TV tersimpan di TV.

## D. Jadikan layar utama
Tekan Home di TV, pilih **Bardi TV > Selalu**. Setelah itu baru jalankan `2-matikan-launcher-tahap2.bat`.

## E. Pertama kali
- Mode Kamar: halaman login program muncul sekali. Colok keyboard USB, login dengan akun yang punya hak Multiview. Login tersimpan.
- Mode Outdoor: kalau IPC Bardi minta QR, QR dikirim ke Telegram dan ke Beranda.
- Setelah itu setiap TV menyala: Tailscale lebih dulu, lalu aplikasi membuka mode terakhir otomatis. Tombol Kembali di remote = ke menu pilih mode.

## Catatan
- Logo "Realme" dan "Android TV" saat TV baru menyala adalah bawaan firmware, tidak bisa dihapus dari aplikasi.
- Remote: tombol arah menggerakkan kursor, OK = klik. Mouse dan keyboard USB langsung bisa dipakai.
- Update aplikasi TV: lewat ADB (`adb install -r app-debug.apk`).
