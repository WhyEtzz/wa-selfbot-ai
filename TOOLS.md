# Daftar alat dan fitur bot

Cek daftar ini dulu. Bila ada alat/fitur yang cocok, langsung pakai tanpa rencana.
Rencana hanya dibuat bila tidak ada yang cocok dan tugas butuh beberapa langkah.
File ini diperbarui otomatis setiap fitur dipasang atau dihapus.

## Alat bawaan

| alat | parameter (input) | fungsi |
| --- | --- | --- |
| sysinfo | (tanpa input) | CPU, RAM, disk, dan uptime perangkat |
| search | kata kunci | cari web multi-sumber (perbandingan HP otomatis diperluas ke spesifikasi & harga) |
| browse | URL halaman | buka halaman dan ambil teksnya |
| terminal | perintah shell | jalankan perintah terminal (perintah berisiko minta konfirmasi) |
| feature | deskripsi fitur (sebut nama bila memperbaiki) | buat atau perbaiki fitur bot |
| run | "nama_fitur argumen" | jalankan fitur terpasang sesuai parameternya |
| html | kode HTML lengkap | kirim halaman HTML ke chat |
| send | path file (opsional "path\|caption"; boleh diawali sticker/image/video/audio/document) | kirim file lokal ke chat |
| qmedia | (tanpa input) | unduh media dari pesan yang di-reply pengguna ke perangkat, balas path dan detailnya |
| code | nama fitur | baca kode fitur tanpa mengirim ke chat |
| remove | nama fitur | hapus fitur |
| reset | (tanpa input) | lupakan riwayat chat |

## Fitur terpasang

| fitur | parameter (input) | fungsi |
| --- | --- | --- |
| dl | <link TikTok/Instagram/Pinterest> | Unduh video TikTok, Instagram, dan Pinterest |
| interactive | interactive — tanpa argumen; ctx.args diabaikan, pesan dikirim ke chat tempat perintah dipakai | Kirim pesan WhatsApp interactive (interactiveMessage + nativeFlowMessage) ke chat pengirim |
| lirik | lirik <judul> \| lirik <artis> - <judul> \| lirik <judul> - <artis> \| lirik <judul> by <artis> \| lirik <judul> oleh <artis> \| lirik <URL genius> \| lirik cari <kata kunci> | Mencari lirik lagu dari beberapa sumber (multi-source fallback) |
| sticker | path gambar (atau media yang dikirim/di-reply) \| create ["path"] \| rename ["path file.webp" \|] <pack> [\| <publisher>] [\| <emoji ...>] \| rename <pack> [\| <publisher>] \| rename publisher <teks> \| rename set default <pack> [\| <publisher>] [\| <emoji ...>] \| reset \| info [path file.webp] | Buat sticker WhatsApp dan baca/tulis metadata EXIF sticker WebP (pack name, publisher, pack id, emojis) murni Node.js tanpa encode ulang |
| toimg | path file gambar/sticker atau URL gambar (opsional; bila kosong memakai media yang dikirim/di-reply). Contoh: toimg data/media/sticker-1.webp \| toimg https://contoh.com/a.webp \| reply stiker lalu ketik toimg | Ubah sticker WebP atau gambar apa pun menjadi PNG 512x512 (latar transparan) lalu kirim ke chat |
| yt | yt <url youtube \| judul> [audio\|mp3\|lagu\|music] [video] [144p\|240p\|360p\|480p\|720p\|1080p\|1440p\|2160p] | Unduh video atau audio dari YouTube memakai yt-dlp lokal (tools/yt-dlp.exe) dan ffmpeg |
