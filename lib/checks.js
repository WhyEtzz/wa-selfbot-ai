import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export const DEVICE_FILE = path.join('data', 'device.json')

// identitas device ini: hostname + platform + arsitektur (OS release bisa berubah saat update, itu tetap device yang sama)
export function fingerprint() {
  return {
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    osType: os.type(),
    osRelease: os.release(),
    node: process.version,
    cpu: os.cpus()[0]?.model || '-',
  }
}
export function sameDevice(a, b) {
  if (!a || !b) return false
  return a.hostname === b.hostname && a.platform === b.platform && a.arch === b.arch
}
export const describeDevice = d => (d ? `${d.hostname || '?'} · ${d.platform}/${d.arch} · ${d.osType || ''} ${d.osRelease || ''}`.trim() : '-')

const item = (name, required, status, detail, fix = '') => ({ name, required, status, detail, fix })

export function checkNode() {
  const m = process.version.match(/^v(\d+)\.(\d+)\.(\d+)/)
  const ok = !!m && (Number(m[1]) > 20 || (Number(m[1]) === 20 && Number(m[2]) >= 9))
  return item('Node.js >=20.9', true, ok ? 'ok' : 'missing', process.version, 'Install Node.js 20.9+ dari nodejs.org')
}

// kehadiran package.json tiap dependency langsung; load native dicek terpisah di checkNative
export function checkPackages() {
  let names = []
  try { names = Object.keys(JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies || {}) }
  catch { return [item('npm packages', true, 'missing', 'package.json tidak terbaca', 'Jalankan: npm install')] }
  const missing = names.filter(n => !fs.existsSync(path.join('node_modules', n, 'package.json')))
  return missing.length
    ? [item('npm packages', true, 'missing', `Belum terinstall: ${missing.join(', ')}`, 'Jalankan: npm install')]
    : [item('npm packages', true, 'ok', `${names.length} package terinstall: ${names.join(', ')}`)]
}

export async function checkNative() {
  const out = []
  try {
    const sharp = (await import('sharp')).default
    await sharp({ create: { width: 1, height: 1, channels: 3, background: '#ffffff' } }).png().toBuffer()
    out.push(item('sharp (native)', true, 'ok', 'ter-load & encode test OK'))
  } catch (e) { out.push(item('sharp (native)', true, 'missing', `gagal load: ${String(e.message).slice(0, 120)}`, 'Jalankan: npm install (sharp butuh binary platform @img/sharp-*)')) }
  try {
    const DB = (await import('better-sqlite3')).default
    const db = new DB(':memory:')
    db.exec('create table t(x)')
    db.close()
    out.push(item('better-sqlite3 (native)', true, 'ok', 'in-memory test OK'))
  } catch (e) { out.push(item('better-sqlite3 (native)', process.env.WA_LIB === 'zapo', 'missing', `gagal load: ${String(e.message).slice(0, 120)}`, 'Jalankan: npm install (wajib penuh hanya untuk WA_LIB=zapo)')) }
  return out
}

export async function checkChromium() {
  try {
    const { chromium } = await import('playwright')
    const exe = chromium.executablePath()
    return fs.existsSync(exe)
      ? item('Playwright Chromium', true, 'ok', exe)
      : item('Playwright Chromium', true, 'missing', `binary tidak ditemukan: ${exe}`, 'Jalankan: npx playwright install chromium')
  } catch (e) { return item('Playwright Chromium', true, 'missing', String(e.message).slice(0, 120), 'npm install lalu npx playwright install chromium') }
}

export function checkBinary(name, fix) {
  try {
    const out = execFileSync(name, ['-version'], { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] })
    return item(name, true, 'ok', String(out).split('\n')[0].trim().slice(0, 90))
  } catch { return item(name, true, 'missing', `${name} tidak ditemukan di PATH`, fix || `Install ${name} dan pastikan masuk PATH, lalu restart terminal`) }
}

// urutan exe sama dengan plugins/sticker.js; 'py' saja = jalan tapi beri catatan agar masuk PATH langsung
export function checkPython(exes = ['python', 'python3', 'py']) {
  for (const exe of exes) {
    try {
      const v = execFileSync(exe, ['-c', 'import PIL,sys; print(sys.version.split()[0]+"|"+PIL.__version__)'], { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
      const [pyv, pilv] = v.split('|')
      return exe === 'py'
        ? item('python+Pillow', true, 'warn', `jalan via py launcher (Python ${pyv}, Pillow ${pilv})`, 'Daftarkan python/python3 di PATH agar tidak bergantung py launcher')
        : item('python+Pillow', true, 'ok', `${exe} (Python ${pyv}, Pillow ${pilv})`)
    } catch {}
  }
  return item('python+Pillow', true, 'missing', 'python/python3/py tidak jalan atau Pillow (PIL) belum terinstall', 'Install Python, lalu: python -m pip install Pillow (fitur sticker dari JPG/PNG)')
}

export function checkEnv() {
  const key = process.env.AI_API_KEY || process.env.FREEPI_API_KEY
  return [
    item('API key AI', true, key ? 'ok' : 'missing', key ? 'terisi (nilai tidak disimpan/ditampilkan)' : 'FREEPI_API_KEY/AI_API_KEY kosong di .env', 'Isi FREEPI_API_KEY di .env (lihat .env.example)'),
    item('AI base URL', false, 'ok', process.env.AI_BASE_URL || 'default https://inference.freepi.ai/v1'),
  ]
}

// alat opsional di luar kebutuhan bot (mis. webmux/bun/yt-dlp): dilaporkan, tidak menggagalkan bot
export function checkOptional(name, fix) {
  for (const arg of ['--version', '-version']) {
    try {
      const out = execFileSync(name, [arg], { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] })
      return item(name, false, 'ok', String(out).trim().split('\n')[0].slice(0, 80))
    } catch {}
  }
  return item(name, false, 'missing', `${name} tidak ada di PATH (opsional, bot tetap jalan)`, fix || `Install ${name} bila perlu`)
}

// jalan tiap start: bandingkan fingerprint dengan data/device.json, perbarui catatan, kembalikan hasil cek
export async function runStartupCheck() {
  const now = Date.now()
  const device = fingerprint()
  let saved = null
  try { saved = JSON.parse(fs.readFileSync(DEVICE_FILE, 'utf8')) } catch {}
  const prev = saved?.device || null
  const isNewDevice = !prev || !sameDevice(prev, device)

  const items = [
    checkNode(),
    ...checkPackages(),
    ...(await checkNative()),
    await checkChromium(),
    checkBinary('ffmpeg', 'Install: winget install ffmpeg (Windows) / apt install ffmpeg (Linux), lalu restart terminal'),
    checkPython(),
    ...checkEnv(),
    checkOptional('ffprobe'),
    checkOptional('bun', 'irm bun.sh/install.ps1 | iex (PowerShell) / curl -fsSL https://bun.sh/install | bash'),
    checkOptional('webmux', 'bun install -g webmux (butuh Bun)'),
    checkOptional('yt-dlp', 'pip install yt-dlp / winget install yt-dlp bila perlu unduh via terminal'),
  ]
  const missing = items.filter(i => i.status === 'missing' && i.required)
  const known = Array.isArray(saved?.knownDevices) ? [...saved.knownDevices] : []
  if (isNewDevice && prev) known.unshift({ device: prev, lastSeen: saved.lastSeen || null })

  const record = {
    device,
    firstSeen: isNewDevice ? now : (saved.firstSeen || now),
    lastSeen: now,
    boots: isNewDevice ? 1 : (saved.boots || 0) + 1,
    previousDevice: isNewDevice ? prev : (saved.previousDevice || null),
    knownDevices: known.slice(0, 5),
    lastCheck: {
      at: now,
      isNewDevice,
      ok: missing.length === 0,
      missing: missing.map(i => i.name),
      warn: items.filter(i => i.status === 'warn').map(i => i.name),
      items,
    },
  }
  try { fs.mkdirSync('data', { recursive: true }); fs.writeFileSync(DEVICE_FILE, JSON.stringify(record, null, 2) + '\n') } catch {}
  return record
}
