# Opsi 1: Kredensial Azure untuk Integrasi SharePoint

Dokumen ini menjelaskan opsi pertama yang kita pertimbangkan untuk menghubungkan aplikasi ke SharePoint, dan hal-hal yang perlu disiapkan sebelum kredensial diserahkan. Ditulis untuk Rizqu.

## Inti opsi ini

Kita memakai satu aplikasi di Azure AD (sekarang Microsoft Entra ID) yang diberi izin untuk membaca dan menulis ke satu SharePoint site dan satu list tertentu. Aplikasi masuk sendiri tanpa melibatkan login pengguna, jadi yang dibutuhkan hanya tiga nilai:

- `SECRET` — client secret dari aplikasi Azure.
- `SITE_ID` — identitas SharePoint site yang jadi tujuan.
- `LIST_ID` — identitas list di dalam site tersebut.

Pendekatan ini sering disebut app-only access. Cocok kalau integrasi berjalan di backend dan tidak perlu tahu siapa pengguna yang sedang membuka aplikasi.

Perlu dicatat: tiga nilai itu baru berguna kalau izin aplikasinya sudah benar. Secret tanpa izin yang sesuai akan gagal saat memanggil Microsoft Graph, dan pesan errornya biasanya tidak menjelaskan sebab sebenarnya. Karena itu bagian pertanyaan di bawah lebih banyak soal izin dan kepemilikan, bukan soal nilai secret-nya.

## Yang perlu dipahami sebelum menyerahkan kredensial

**Secret itu setara password.** Siapa pun yang memilikinya bisa bertindak sebagai aplikasi tersebut selama secret masih berlaku. Jangan dikirim lewat chat, email biasa, atau ditaruh di repo. Kami bisa menyediakan jalur penyerahan terpisah, misalnya secret manager atau input langsung ke environment server.

**Secret punya masa berlaku.** Azure membatasi umur secret (umumnya 6, 12, atau 24 bulan, tergantung yang dipilih saat dibuat). Kalau habis, integrasi berhenti tanpa peringatan dari sisi SharePoint. Kita perlu tahu tanggal kedaluwarsanya dan siapa yang bertanggung jawab merotasi.

**Izin harus diberi oleh admin tenant.** Izin tingkat aplikasi seperti `Sites.Read.All` atau `Sites.ReadWrite.All` memerlukan admin consent. Kalau Rizqu bukan admin, proses ini mungkin harus lewat tim IT.

**Akses sebaiknya dibatasi ke satu site.** Izin `Sites.Selected` lebih aman daripada `Sites.ReadWrite.All`, karena aplikasi hanya bisa menyentuh site yang secara eksplisit diberikan. Kalau memungkinkan, kita pilih yang terbatas.

**Kredensial tidak boleh ada di sisi klien.** Semua panggilan ke Graph dilakukan dari backend. Kalau aplikasi ini juga punya frontend, frontend tidak boleh menerima `SECRET`.

## Pertanyaan untuk Rizqu

### Soal aplikasi Azure

1. Aplikasi Azure mana yang akan dipakai: aplikasi milik tim Rizqu, atau kita membuat aplikasi baru di tenant yang sama?
2. Berapa `tenant ID` dan `client ID` aplikasi tersebut?
3. Apakah aplikasi sudah terdaftar, atau masih perlu dibuat?
4. Siapa pemilik aplikasi di Azure, dan siapa yang bisa mengubah konfigurasinya?

### Soal izin

5. Izin Microsoft Graph apa saja yang sudah diberikan ke aplikasi ini?
6. Apakah izin tersebut sudah mendapat admin consent, atau masih menunggu?
7. Apakah bisa memakai `Sites.Selected` dan membatasi akses ke satu site saja?
8. Apakah aplikasi perlu menulis, atau cukup membaca? Ini menentukan apakah kita butuh `ReadWrite` atau hanya `Read`.
9. Apakah ada kebijakan conditional access, IP allowlist, atau pembatasan lokasi yang bisa memblokir panggilan dari server kami?

### Soal target data

10. URL lengkap SharePoint site yang jadi tujuan, supaya kami bisa memastikan `SITE_ID` yang diberikan cocok.
11. Nama list yang dipakai, dan apakah `LIST_ID` mengacu ke list itu.
12. Apakah list tersebut memakai kolom kustom? Kalau ya, apakah ada dokumentasi nama internal kolomnya?
13. Apakah data di list ini tergolong sensitif? Kalau ya, apakah ada aturan retensi atau larangan menyimpan salinan di luar SharePoint?

### Soal secret dan operasional

14. Kapan `SECRET` dibuat dan kapan tanggal kedaluwarsanya?
15. Siapa yang akan merotasi secret, dan bagaimana kami diberi tahu sebelum masa berlakunya habis?
16. Bagaimana cara Rizqu menyerahkan secret? Kami sarankan bukan lewat chat atau email.
17. Kalau secret dicabut atau aplikasi dihapus, siapa kontak pertama yang bisa dihubungi?
18. Apakah ada lingkungan terpisah untuk pengujian (site atau list uji), atau kita langsung memakai data produksi?

## Asumsi yang perlu dikonfirmasi

Dokumen ini mengasumsikan integrasi berjalan app-only lewat Microsoft Graph, dengan satu aplikasi Azure yang diberi akses ke satu site dan satu list. Kalau ternyata Rizqu bermaksud memakai delegated access (login pengguna) atau layanan selain SharePoint, susunan kredensialnya berbeda dan dokumen ini perlu disesuaikan.

Kami juga belum tahu apakah `SITE_ID` dan `LIST_ID` yang dimaksud adalah format Graph (misalnya `hostname,siteCollectionId,webId`) atau format lain. Ini sebaiknya dipastikan sebelum implementasi dimulai, karena format yang salah akan menghasilkan error 400 yang sulit dilacak.

## Langkah berikutnya

Setelah jawaban di atas terkumpul, kami bisa memetakan izin yang dibutuhkan, menyiapkan variabel environment, dan menguji satu panggilan baca sederhana ke list sebelum menulis apa pun. Uji baca ini penting: kalau berhasil, sebagian besar masalah konfigurasi Azure sudah terlewati.
