<p align="center">
<img src="https://media0.giphy.com/media/v1.Y2lkPTc5MGI3NjExMTlnM3hvZnJ2Ym5vemJmNThtcWl5c2w1bnJkbzJvYTI2ZXdraGZubSZlcD12MV9pbnRlcm5hbF9naWZfYnlfaWQmY3Q9Zw/8JCIWBz8oRRLZmZhNn/giphy.gif" alt="anime" width="128" height="128"/>
</p>

<p align="center">
<a href="#"><img title="Selfbot AI" src="https://img.shields.io/badge/Selfbot-AI-green?colorA=%23ff0000&colorB=%23017e40&style=for-the-badge"></a>
</p>

<p align="center">
<a href="#"><img title="Node.js" src="https://img.shields.io/badge/Node.js-%3E%3D20.9-orange.svg?style=for-the-badge&logo=node.js"></a>
<a href="#"><img title="Baileys" src="https://img.shields.io/badge/WA__LIB-Baileys%20%7C%20Zapo-blue.svg?style=for-the-badge&logo=whatsapp"></a>
<a href="#"><img title="AI" src="https://img.shields.io/badge/AI-Freepi-purple.svg?style=for-the-badge"></a>
</p>

<p align="center">
<a href="#"><img title="Platform" src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux-blue?style=flat-square"></a>
<a href="#"><img title="Dashboard" src="https://img.shields.io/badge/Dashboard-localhost%3A3030-orange?style=flat-square"></a>
<a href="#"><img title="License" src="https://img.shields.io/badge/License-Open%20Source-green?style=flat-square"></a>
</p>

## Information

#### Selfbot WhatsApp bertenaga AI. Cukup kirim `.ai <permintaan>`, bot mengerjakan tugasnya sendiri: cari web, terminal, unduh media, buat fitur baru, dan banyak lagi.

#### Script ini terbuka untuk siapa saja! Jual beli script dilarang!

## Note

- Masalah yang timbul ditanggung pengguna
- Semua pengaturan ada di file `.env` dan bisa diubah dari dashboard
- Daftar alat dan fitur terpasang ada di [`TOOLS.md`](TOOLS.md)
- Jangan bagikan `FREEPI_API_KEY` atau isi folder `data/` ke siapa pun

## Donate

### - Traktir Penulis

<a href="#"><img src="https://img.shields.io/badge/Donate-Saweria-red?style=for-the-badge"></a>

## This Project Needed

<a href="https://nodejs.org/en/">Node.js 20.9+</a>
<a href="https://www.ffmpeg.org/">FFmpeg</a>
<a href="https://www.python.org/">Python + Pillow</a>
<a href="https://playwright.dev/">Playwright Chromium</a>
<a href="https://github.com/yt-dlp/yt-dlp">yt-dlp</a> (opsional)

### Install

Clone this project

```
> git clone <url-repo-ini>
> cd wa-selfbot-ai
```

Install the script:

```
> npm install
```

Di Linux, install dependensi Chromium dulu:

```
> npx playwright install-deps chromium
```

Salin file `.env.example` menjadi `.env`, lalu isi `FREEPI_API_KEY` (ambil di [freepi.ai/dashboard/api](https://freepi.ai/dashboard/api)):

```
> cp .env.example .env
```

### Usage

1. Run The Script

```
> npm start
```

2. Buka dashboard di `http://localhost:3030`, lalu scan QR

3. Kirim `.menu`, lalu `.ai <permintaan>` dari akunmu sendiri

Contoh:

```
.ai cari berita teknologi hari ini
.ai cek sisa penyimpanan server
.ai buat fitur cek cuaca
.ai unduh <link tiktok/ig>
.ai jadikan foto yang aku reply stiker
```

4. Stop The Script

```
> ctrl + c
```

Di VPS, akses dashboard lewat SSH tunnel:

```
> ssh -L 3030:localhost:3030 user@server
```

> Enjoyyy

## Perintah

| Perintah | Fungsi |
| --- | --- |
| `.menu` | Lihat daftar perintah dan fitur |
| `.ai <perintah>` | Kirim tugas ke AI |
| `.ai mode self/owner/public` | Ubah mode bot |
| `.ai stop` | Hentikan tugas yang berjalan |
| `ya` / `tidak` | Jawab konfirmasi (perintah terminal berisiko, pasang/hapus fitur) |

## Fitur Terpasang

- **dl** — unduh video TikTok, Instagram, dan Pinterest
- **lirik** — cari lirik lagu dari beberapa sumber
- **sticker** — buat sticker WhatsApp dan atur metadata EXIF-nya
- **toimg** — ubah sticker WebP atau gambar menjadi PNG 512x512
- **yt** — unduh video atau audio YouTube dengan yt-dlp dan ffmpeg
- **interactive** — kirim pesan WhatsApp interactive ke chat

AI juga bisa membuat fitur baru sendiri lewat `.ai buat fitur ...`, lalu meminta persetujuanmu sebelum dipasang.

## Environment

| Variabel | Keterangan |
| --- | --- |
| `WA_LIB` | `baileys` atau `zapo` (ganti lib berarti scan ulang) |
| `PREFIX` | Prefix perintah, default `.! / #` |
| `FREEPI_API_KEY` | API key AI dari freepi.ai |
| `FREEPI_MODEL` | Model AI, default `deepseek-v4.1-flash` |
| `DASH_PORT` | Port dashboard, default `3030` |
| `RICH` | `true` atau `false` untuk pesan rich (tabel, markdown) |
| `MAX_STEPS` | Batas langkah AI per tugas, default `10` |
| `LOG_LEVEL` | `normal` atau `debug` |
| `MODE` | `self`, `owner`, atau `public` |
| `OWNER` | Nomor owner untuk mode `owner`, pisahkan dengan koma |
| `AI_BASE_URL`, `AI_API_KEY` | Opsional, untuk penyedia lain yang kompatibel OpenAI |

## Last

#### THANKS TO

- [`ALLAH SWT`]
- [`Ichizza`](https://github.com/Ichizza) — inspirasi tampilan README
- [`Baileys`](https://github.com/WhiskeySockets/Baileys)
- [`Zapo`](https://www.npmjs.com/package/zapo-js)
- [`Playwright`](https://playwright.dev/)
- [`Freepi`](https://freepi.ai/)
