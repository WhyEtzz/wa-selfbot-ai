# Selfbot AI
1. `npm install` (Node 20.9+; Linux: `npx playwright install-deps chromium`)
2. `cp .env.example .env`, isi FREEPI_API_KEY (freepi.ai/dashboard/api)
3. `npm start`, buka http://localhost:3030, scan QR
4. Kirim `.menu`, lalu `.ai <permintaan>` dari akunmu sendiri

WA_LIB=baileys atau zapo (ganti lib berarti scan ulang).
Di VPS: `ssh -L 3030:localhost:3030 user@server`.

Tiap start, bot mengecek kelengkapan (Node, package npm, ffmpeg, Python+Pillow, Chromium Playwright, API key) dan menyimpan identitas device+OS di `data/device.json`. Hostname/platform/arch yang berubah terdeteksi sebagai device baru (pindah device/VPS). Hasil cek dilaporkan murni lewat Node.js — konsol/banner, log dashboard, dan `data/device.json` (tidak lewat WhatsApp); yang belum terinstall tercatat dengan cara installnya. `bun`/`webmux`/`yt-dlp` hanya dilaporkan sebagai opsional.
Tool AI membalas JSON; tool-call XML (`<invoke>`) yang bocor tetap diparse bila terbaca, bila tidak terbaca diminta ulang 2x lalu pemilik diberi notifikasi error — XML mentah tidak pernah dikirim ke chat.
Hasil download terhapus otomatis setelah selesai dikirim: media WhatsApp yang diunduh bot ke `data/media`, file WebP hasil plugin sticker, dan file baru di folder proyek/`data/media` hasil perintah terminal dihapus di akhir tugas (file tidak ikut terhapus selama tugas menunggu konfirmasi). File lama milik pengguna yang dikirim lewat alat `send` tidak ikut dihapus.
