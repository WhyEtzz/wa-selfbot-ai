import fs from 'node:fs'
import { plugins } from './features.js'

export const TOOLS_FILE = 'TOOLS.md'

const BUILTIN = [
  ['sysinfo', '(tanpa input)', 'CPU, RAM, disk, dan uptime perangkat'],
  ['search', 'kata kunci', 'cari web multi-sumber (perbandingan HP otomatis diperluas ke spesifikasi & harga)'],
  ['browse', 'URL halaman', 'buka halaman dan ambil teksnya'],
  ['terminal', 'perintah shell', 'jalankan perintah terminal (perintah berisiko minta konfirmasi)'],
  ['feature', 'deskripsi fitur (sebut nama bila memperbaiki)', 'buat atau perbaiki fitur bot'],
  ['run', '"nama_fitur argumen"', 'jalankan fitur terpasang sesuai parameternya'],
  ['html', 'kode HTML lengkap', 'kirim halaman HTML ke chat'],
  ['send', 'path file (opsional "path|caption"; boleh diawali sticker/image/video/audio/document)', 'kirim file lokal ke chat'],
  ['qmedia', '(tanpa input)', 'unduh media dari pesan yang di-reply pengguna ke perangkat, balas path dan detailnya'],
  ['code', 'nama fitur', 'baca kode fitur tanpa mengirim ke chat'],
  ['remove', 'nama fitur', 'hapus fitur'],
  ['reset', '(tanpa input)', 'lupakan riwayat chat'],
]

const cell = s => String(s || '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()

export function renderTools() {
  const feat = [...plugins.values()].map(p => `| ${p.name} | ${cell(p.usage || '(lihat deskripsi)')} | ${cell(p.desc)} |`)
  return [
    '# Daftar alat dan fitur bot',
    '',
    'Cek daftar ini dulu. Bila ada alat/fitur yang cocok, langsung pakai tanpa rencana.',
    'Rencana hanya dibuat bila tidak ada yang cocok dan tugas butuh beberapa langkah.',
    'File ini diperbarui otomatis setiap fitur dipasang atau dihapus.',
    '',
    '## Alat bawaan',
    '',
    '| alat | parameter (input) | fungsi |',
    '| --- | --- | --- |',
    ...BUILTIN.map(([n, usage, desc]) => `| ${n} | ${cell(usage)} | ${cell(desc)} |`),
    '',
    '## Fitur terpasang',
    '',
    '| fitur | parameter (input) | fungsi |',
    '| --- | --- | --- |',
    ...(feat.length ? feat : ['| (belum ada) | - | - |']),
    '',
  ].join('\n')
}

export function writeTools() {
  const text = renderTools()
  try { fs.writeFileSync(TOOLS_FILE, text, 'utf8') } catch {}
  return text
}

export function readTools() {
  try { return fs.readFileSync(TOOLS_FILE, 'utf8') } catch { return writeTools() }
}
