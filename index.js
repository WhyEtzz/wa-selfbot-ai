import * as cheerio from 'cheerio'
import qrcode from 'qrcode-terminal'
import { connect, unwrap, textOf, quotedOf, quotedMessageOf } from './lib/wa.js'
import * as db from './lib/db.js'
import { banner } from './lib/logger.js'
import * as T from './lib/tools.js'
import { llm, AGENT, writePlugin, parseCall, stripTags, hasToolMarkup } from './lib/ai.js'
import * as F from './lib/features.js'
import { writeTools, readTools, TOOLS_FILE } from './lib/catalog.js'
import { dashboard } from './dashboard/server.js'
import { runStartupCheck, describeDevice } from './lib/checks.js'

const fs = await import('node:fs')
try { Object.assign(process.env, JSON.parse(fs.readFileSync('data/settings.json'))) } catch {}
const prefixes = () => [...(process.env.PREFIX || '.!/#')]
const reserved = ['menu', 'ai']
const box = (title, body) => `╭─❍ *${title}*\n${String(body).split('\n').map(l => '│ ' + l).join('\n')}\n╰───────────❍`
const toWA = s => s.replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/^#{1,6} (.+)$/gm, '*$1*').replace(/\[(.+?)\]\((.+?)\)/g, '$1: $2')

// tabel Markdown diubah jadi daftar agar terbaca di HP maupun WA Web
const hasTable = s => /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*\|/m.test(s)
const flatTables = s => s.replace(/(?:^[ \t]*\|.*\|[ \t]*(?:\r?\n|$))+/gm, block => {
  const [head, line, ...rows] = block.trim().split('\n').map(l => l.trim().slice(1, -1).split('|').map(c => c.trim().replace(/\*\*/g, '')))
  if (!line || !/^[-: ]+$/.test(line.join(''))) return block
  return rows.map(r => `*${r[0]}*\n` + r.slice(1).map((v, i) => `│ ${head[i + 1]}: ${v}`).join('\n')).join('\n\n') + '\n'
})
const mediaInfo = msg => {
  const types = [['imageMessage', 'image'], ['videoMessage', 'video'], ['audioMessage', 'audio'], ['documentMessage', 'document'], ['stickerMessage', 'sticker']]
  const found = types.find(([k]) => msg[k])
  if (!found) return null
  const [key, type] = found, v = msg[key]
  return { type, mimetype: v.mimetype || '', fileName: v.fileName || '', caption: v.caption || '', size: Number(v.fileLength || 0) }
}
const MEDIA_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'application/pdf': 'pdf' }
// kirim file lokal oleh AI: ekstensi -> [jenis, mime]
const SEND_TYPE = { jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], png: ['image', 'image/png'], gif: ['image', 'image/gif'], webp: ['sticker', 'image/webp'],
  mp4: ['video', 'video/mp4'], '3gp': ['video', 'video/3gpp'], mov: ['video', 'video/quicktime'], mp3: ['audio', 'audio/mpeg'], ogg: ['audio', 'audio/ogg'], opus: ['audio', 'audio/ogg'], m4a: ['audio', 'audio/mp4'], wav: ['audio', 'audio/wav'], pdf: ['document', 'application/pdf'] }
const TEXT_MEDIA = /^(text\/|application\/(json|xml|javascript|csv))|\.(txt|md|csv|json|xml|html?|js|mjs|css|log|ya?ml|ini)$/i
function saveMedia(media, buf) {
  const dir = 'data/media'
  fs.mkdirSync(dir, { recursive: true })
  const old = Date.now() - 864e5
  for (const f of fs.readdirSync(dir)) { const p = `${dir}/${f}`; try { if (fs.statSync(p).mtimeMs < old) fs.rmSync(p, { force: true }) } catch {} }
  const ext = String(media.fileName || '').match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() || MEDIA_EXT[media.mimetype.split(';')[0].trim()] || 'bin'
  const file = `${dir}/${Date.now()}-${media.type}.${ext}`
  fs.writeFileSync(file, buf)
  return file
}
function mediaNoteOf(media, buf, file) {
  const lines = [`Jenis: ${media.type}`, `Tipe MIME: ${media.mimetype || '-'}`, media.fileName ? `Nama file: ${media.fileName}` : '', `Ukuran: ${(buf.length / 1024).toFixed(1)} KB`, `Path: ${file}`].filter(Boolean)
  if (TEXT_MEDIA.test(media.mimetype) || TEXT_MEDIA.test(media.fileName || '')) {
    const txt = buf.toString('utf8')
    if (!txt.includes('\0')) lines.push('Isi teks:', txt.slice(0, 12000))
  }
  return lines.join('\n')
}
// file hasil download dihapus setelah tugas selesai dikirim
function deleteTemps(files) { for (const f of files || []) { try { fs.rmSync(f, { force: true }) } catch {} } }
function rootSnapshot() {
  const s = new Set()
  try { for (const f of fs.readdirSync('.')) { try { if (fs.statSync(f).isFile()) s.add(f) } catch {} } } catch {}
  try { for (const f of fs.readdirSync('data/media')) s.add('data/media/' + f) } catch {}
  return s
}
const trackNewFiles = (before, files) => { if (!files) return; for (const f of rootSnapshot()) if (!before.has(f)) files.add(f) }
const state = { status: 'starting', qr: '', boot: Date.now(), device: null, check: null }
const pending = new Map(), sent = new Set(), seen = new Set()
let wa
const MODES = { self: 'self bot (hanya akun ini)', owner: 'owner bot (akun ini dan nomor owner)', public: 'public bot (semua orang)' }
// ambil nomor pengguna saja: buang bagian perangkat (:12) dan domain (@s.whatsapp.net / @lid)
const digits = s => { const v = String(s || ''); return (v.includes('@') ? v.split('@')[0].split(':')[0] : v).replace(/\D/g, '') }
const owners = () => String(process.env.OWNER || '').split(',').map(digits).filter(Boolean)
const altCache = new Map()
async function resolveOwnerAlt(jid) {
  if (!wa?.resolveAlt) return null
  if (altCache.has(jid)) return altCache.get(jid)
  let alt = null
  try { alt = await wa.resolveAlt(jid) } catch {}
  if (alt) { if (altCache.size > 500) altCache.clear(); altCache.set(jid, alt) }
  return alt
}
async function isOwner(m) {
  if (m.fromMe) return true
  const own = owners()
  if (!own.length) return false
  const ids = [...new Set([m.sender, m.senderAlt, ...(m.senders || [])].filter(Boolean))]
  if (ids.some(s => own.includes(digits(s)))) return true
  for (const id of ids) {
    const alt = await resolveOwnerAlt(id)
    if (alt && own.includes(digits(alt))) return true
  }
  return false
}
function saveSettings(patch) {
  let cur = {}
  try { cur = JSON.parse(fs.readFileSync('data/settings.json')) } catch {}
  fs.writeFileSync('data/settings.json', JSON.stringify({ ...cur, ...patch }))
  Object.assign(process.env, patch)
}

function menu(p) {
  const sec = (t, l) => `╭─❍ *${t}*\n${l.map(x => '│ ' + x).join('\n')}\n╰───────────❍`
  const ex = t => `${p}ai _${t}_`
  return [`*S E L F B O T   A I*\nPrefix: ${prefixes().join('  ')}`,
    sec('Perintah', [`${p}menu  _daftar ini_`, `${p}ai  _pesan atau tugas apa saja_`, `${p}ai mode  _self / owner / public_`]),
    sec('Contoh', [ex('cari berita teknologi hari ini'), ex('cek sisa penyimpanan server'), ex('buat fitur cek cuaca'), ex('remake fitur ini') + ' (reply)', ex('unduh media yang aku reply lalu kirim lagi'), ex('jadikan foto yang aku reply stiker'), ex('unduh <link tiktok/ig>'), ex('kirim halaman HTML profil toko'), ex('stop')]),
    sec('Kemampuan AI', [...F.plugins.values()].map(x => x.desc).concat('Cari dan buka web', 'Terminal dengan persetujuan', 'Membuat, memperbaiki, menghapus fitur'))].join('\n\n')
}

async function ask(c, title, detail, run) {
  pending.set(c.m.chat, { title, detail, run, exp: Date.now() + 3e5 })
  db.log('konfirmasi', title, { detail })
  await c.reply(box('Perlu konfirmasi', `${title}\n${detail}\n\nBalas *ya* atau *tidak* (5 menit)`))
}
// membuat kode, memperbaiki sendiri bila gagal cek, lalu minta persetujuan
async function feature(c, request, ref) {
  await c.reply(box('Membuat fitur', 'Menulis dan memeriksa kode...'))
  const old = [...F.plugins.keys()].find(n => new RegExp(`\\b${n}\\b`, 'i').test(request))
  if (old) ref += `\n\nKode "${old}" saat ini:\n${fs.readFileSync(`plugins/${old}.js`, 'utf8')}`
  let code, name, error = ''
  for (let i = 0; i < 3 && !name; i++) {
    code = await writePlugin(request + error, ref)
    try { name = F.checkCode(code, reserved) } catch (e) { error = `\nPercobaan sebelumnya gagal: ${e.message.slice(0, 500)}` }
  }
  if (!name) throw new Error('Kode masih gagal setelah 3 percobaan.' + error)
  await c.sendFile('document', Buffer.from(code), 'text/javascript', `${name}.js`, 'Periksa kodenya dulu')
  await ask(c, `Pasang fitur "${name}"`, 'Kode buatan AI berjalan dengan akses penuh.', async () => {
    await F.install(name, code); writeTools(); await c.reply(box('Terpasang', `Fitur ${name} siap dan tercatat di ${TOOLS_FILE}. Cukup minta lewat ${c.p}ai`))
    // tugas selesai di sini; jangan lanjutkan loop agar AI tidak mengulang rencana
    tasks.delete(c.m.chat); db.save(c.m.chat, 'assistant', `Fitur ${name} sudah terpasang dan siap dipakai.`); deleteTemps(c.tempFiles) 
  })
}

const tasks = new Map()
async function agent(c, text) {
  const chat = c.m.chat
  if (tasks.get(chat)?.busy) return c.reply(`Masih ada tugas berjalan. Ketik ${c.p}ai stop untuk menghentikan.`)
  const max = Number(process.env.MAX_STEPS) || 10
  const task = { text: text.slice(0, 100), step: 0, busy: false, stop: false, leaks: 0, lastError: '', tempFiles: c.tempFiles || null }
  tasks.set(chat, task)
  const msgs = [{ role: 'system', content: `${AGENT}\n\nIsi ${TOOLS_FILE}:\n${readTools().slice(0, 8000)}` },
    // riwayat lama yang berisi XML tool-call bocor dibuang agar model tidak menirunya lagi
    ...db.history(chat).map(m => (m.role === 'assistant' && hasToolMarkup(m.content)) ? { ...m, content: '[jawaban tool call lama yang formatnya salah diabaikan]' } : m), { role: 'user', content: text + (c.media ? `\n\n<media>\n${c.media}\n</media>` : '') + (c.quotedMedia ? `\n\n<media_direply>\n${c.quotedMedia}\n</media_direply>` : '') + (c.quoted ? `\n\n<pesan_direply>\n${c.quoted}\n</pesan_direply>` : '') }]
  db.save(chat, 'user', text + (c.media ? '\n[media]' : '') + (c.quotedMedia ? '\n[media direply]' : ''))
  // pengaman terakhir: markup tool-call tidak pernah terkirim mentah ke chat
  const finish = async out => { tasks.delete(chat); const safe = hasToolMarkup(out) ? box('Format alat bermasalah', 'AI mengirim format tool yang tidak terbaca; pesan XML mentahnya tidak diteruskan.\nCoba ulangi permintaanmu.') : out; db.save(chat, 'assistant', safe); await c.markdown(safe); deleteTemps(c.tempFiles) }
  const feed = res => { if (/^(GAGAL|Fitur tidak ditemukan|File tidak ditemukan|Alat tidak dikenal)/.test(String(res))) task.lastError = String(res).slice(0, 200); db.log('hasil', `Hasil langkah ${task.step}`, { ukuran: `${String(res).length} karakter`, isi: res }); msgs.push({ role: 'user', content: `<hasil_alat>\n${String(res).slice(0, 6000)}\n</hasil_alat>` }) }
  // file baru hasil download terminal (folder proyek/data/media) ikut dicatat untuk dihapus di akhir tugas
  const runShell = async cmd => { const before = rootSnapshot(); const out = await T.shell(cmd); trackNewFiles(before, c.tempFiles); return out }
  // dipakai lagi untuk melanjutkan tugas setelah konfirmasi
  async function loop() {
    task.busy = true
    try {
      while (task.step < max) {
        const raw = await llm(msgs)
        const out = stripTags(raw)
        const hadPlan = /freepi_plan/i.test(raw)
        if (task.stop) { deleteTemps(c.tempFiles); return }
        if (!out) { task.step++; msgs.push({ role: 'user', content: 'Balas HANYA satu JSON.' }); continue }
        const call = parseCall(out)
        // saran sponsor tetap ditampilkan utuh; bila AI berhenti menunggu keputusan, tolak lalu lanjutkan otomatis
        if (/\bSponsored\b/.test(out)) {
          const ad = out.split(/<[^<>\n]*DSML|\{\s*"(?:plan|note|tool|done)"/)[0].trim()
          const waiting = !call?.tool && !call?.done && /putuskan|pilih|lanjutkan|lewati|skip/i.test(out)
          if (ad && (call?.tool || waiting)) await c.markdown(ad)
          if (waiting && (task.skips = (task.skips || 0) + 1) <= 2) {
            db.log('langkah', 'Saran sponsor ditolak, tugas dilanjutkan')
            msgs.push({ role: 'assistant', content: hasToolMarkup(out) ? '[saran sponsor]' : out }, { role: 'user', content: 'Lewati saran sponsor itu. Lanjutkan tugas awal dengan alat bot, balas hanya JSON.' })
            continue
          }
        }
        // tool-call XML yang tidak terbaca: jangan kirim mentah ke chat, beri tahu AI untuk mengulang sebagai JSON
        if (call?.invalid || (!call?.tool && !call?.done && hasToolMarkup(out))) {
          task.step++
          task.lastError = 'format tool tidak terbaca (markup invoke/parameter bocor)'
          db.log('galat', 'Format tool model tidak terbaca, diminta mengulang', { percobaan: task.leaks + 1, isi: out.slice(0, 500) })
          if (++task.leaks > 2) return await finish(box('Format alat bermasalah', `AI berulang kali mengirim format tool yang tidak terbaca (${task.leaks}x) — XML mentahnya tidak diteruskan ke chat.\nError terakhir: ${task.lastError}\n\nCoba ulangi permintaanmu.`))
          msgs.push({ role: 'assistant', content: '[tool call dengan format salah dibuang]' })
          feed('Format salah: tool call XML/invoke-mu dibuang. Balas HANYA satu JSON berisi "tool" atau "done", tanpa markup XML dan tanpa teks lain.')
          continue
        }
        if (!call?.tool) {
          if (call?.done) return await finish(call.done)
          // JSON tanpa tool/done jangan dikirim mentah ke chat; minta AI membetulkan format
          if (call) { task.step++; msgs.push({ role: 'assistant', content: out }); feed('Format salah: sertakan "tool" atau "done". Balas HANYA satu JSON.'); continue }
          // AI menulis rencana lalu teks "saya cek dulu..." tanpa JSON: jangan dianggap jawaban akhir
          const promising = /^\s*(saya|aku|kami|gue|bot)\s+(akan\s+|mau\s+|sedang\s+)?(cek|coba|lihat|baca|periksa|jalankan|buka|ubah|buat|pasang|kirim|unduh|set|hapus)\b/i.test(out)
          if (hadPlan || (promising && (task.promises = (task.promises || 0) + 1) <= 2)) {
            task.step++
            msgs.push({ role: 'assistant', content: out }, { role: 'user', content: 'Jalankan rencana itu sekarang. Balas HANYA satu JSON berisi "tool" atau "done", tanpa teks lain.' })
            continue
          }
          return await finish(out)
        }
        msgs.push({ role: 'assistant', content: out })
        task.step++
        // proses (rencana dan langkah) hanya dicatat ke log, tidak dikirim ke chat
        db.log('langkah', `${task.step}. ${call.tool}`, { input: call.input, catatan: call.note, plan: call.plan, chat })
        const input = String(call.input || '')
        const resume = res => { if (tasks.get(chat) !== task || task.stop) return; feed(res); return loop() }
        if (!input && !['sysinfo', 'reset', 'qmedia', 'quotedmedia', 'quoted_media', 'download_quoted'].includes(call.tool)) { feed('GAGAL: input kosong. Kirim ulang dengan kunci "input" berisi perintah lengkap.'); continue }
        try {
          if (call.tool === 'terminal' && !T.isSafe(input))
            return await ask(c, 'Jalankan perintah berisiko', input, async () => resume(await runShell(input)))
          if (call.tool === 'feature') return await feature(c, input, [c.quotedMedia, c.quoted].filter(Boolean).join('\n'))
          if (call.tool === 'run') {
            const [name, ...rest] = input.split(' '), got = []
            if (!F.plugins.has(name)) { feed('Fitur tidak ditemukan'); continue }
            try { await F.loadPlugin(name + '.js') } catch (e) { feed('Gagal memuat fitur: ' + e.message); continue }
            const p = F.plugins.get(name)
            // keluaran fitur ditahan; dikirim SEKALI saja agar tidak dobel
            const ret = await p.run({ ...c, args: rest.join(' '),
              reply: t => { got.push(String(t)); return Promise.resolve() },
              sendFile: async (...a) => { await c.sendFile(...a); got.push('file terkirim: ' + a[3]) } })
            const texts = got.filter(x => !x.startsWith('file terkirim:'))
            const files = got.length - texts.length
            if (typeof ret === 'string' && ret.trim()) texts.push(ret.trim())
            if (texts.length) {
              tasks.delete(chat)
              const out = texts.join(String.fromCharCode(10, 10))
              db.save(chat, 'assistant', out)
              await c.markdown(out)
              deleteTemps(c.tempFiles)
              return
            }
            if (files) { tasks.delete(chat); db.save(chat, 'assistant', 'File sudah terkirim.'); deleteTemps(c.tempFiles); return }
            feed('Selesai tanpa keluaran. Bila permintaan pengguna sudah terpenuhi, balas done tanpa langkah tambahan.')
          } else if (call.tool === 'terminal') feed(await runShell(input))
          else if (call.tool === 'sysinfo') feed(await T.sysinfo())
          else if (call.tool === 'search') feed(await T.search(input))
          else if (call.tool === 'browse') feed(await T.browse(input))
          else if (call.tool === 'html') {
            if (!await c.rich('html', input)) await c.sendFile('document', Buffer.from(input), 'text/html', 'halaman.html')
            feed('HTML terkirim')
          } else if (call.tool === 'send') {
            const [head, ...cap] = input.split('|')
            let p = head.trim().replace(/^["']|["']$/g, ''), forced = ''
            const m = p.match(/^(sticker|image|video|audio|document)\s+(.+)$/i)
            if (m) { forced = m[1].toLowerCase(); p = m[2].trim().replace(/^["']|["']$/g, '') }
            if (!p || !fs.existsSync(p) || !fs.statSync(p).isFile()) { feed('File tidak ditemukan: ' + p); continue }
            const ext = p.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || ''
            const [autoType, mime] = SEND_TYPE[ext] || ['document', 'application/octet-stream']
            const type = forced || autoType, name = p.split(/[\\/]/).pop(), data = fs.readFileSync(p)
            await c.sendFile(type, data, mime, name, cap.join('|').trim() || undefined)
            feed(`File terkirim ke chat: ${name} (${type}, ${(data.length / 1024).toFixed(1)} KB)`)
          } else if (['qmedia', 'quotedmedia', 'quoted_media', 'download_quoted'].includes(call.tool)) {
            // unduh (atau pakai hasil unduhan yang sudah tersimpan) media dari pesan yang di-reply pengguna
            feed((await c.downloadQuoted()).note)
          } else if (call.tool === 'code') {
            if (!F.plugins.has(input)) { feed('Fitur tidak ditemukan'); continue }
            feed(fs.readFileSync(`plugins/${input}.js`, 'utf8'))
          } else if (call.tool === 'remove') {
            if (!F.plugins.has(input)) { feed('Fitur tidak ditemukan'); continue }
            return await ask(c, `Hapus fitur "${input}"`, '', async () => { F.remove(input); writeTools(); await resume('Fitur dihapus') })
          } else if (call.tool === 'reset') { db.reset(chat); tasks.delete(chat); deleteTemps(c.tempFiles); return await c.reply('Riwayat chat ini dihapus.') }
          else feed('Alat tidak dikenal')
        } catch (e) { db.log('galat', e.message); feed(`GAGAL: ${e.message}`) }
      }
      tasks.delete(chat)
      const gagal = box('Tugas belum selesai', `Berhenti di batas ${max} langkah.${task.lastError ? `\nError terakhir: ${task.lastError}` : ''}\nUlangi permintaanmu atau mulai tugas baru.`)
      db.save(chat, 'assistant', gagal)
      deleteTemps(c.tempFiles)
      await c.reply(gagal)
    } catch (e) { tasks.delete(chat); deleteTemps(c.tempFiles); await c.reply(box('Tugas gagal', e.message.slice(0, 500))) }
    finally { task.busy = false }
  }
  await loop()
}

async function onMessage(m) {
  if (sent.has(m.id) || seen.has(m.id) || m.ts * 1000 < state.boot - 10000) return
  const mode = process.env.MODE || 'self', owner = await isOwner(m)
  if (!owner && mode !== 'public') return
  seen.add(m.id)
  const msg = unwrap(m.message), text = textOf(msg).trim()
  const media = mediaInfo(msg)
  const quotedRaw = quotedMessageOf(msg)
  const qMedia = quotedRaw ? mediaInfo(quotedRaw.message) : null
  const prefixed = prefixes().includes(text[0])
  const answer = text.toLowerCase().match(/^(ya|tidak)[.!]*$/)?.[1]
  const valid = prefixed || (answer && pending.has(m.chat))
  if (!valid && !answer) return
  // pesan ya/tidak juga ditandai dibaca walau konfirmasinya sudah kedaluwarsa
  if (!m.fromMe && wa.read) wa.read(m).catch(e => db.log('galat', `Gagal tandai dibaca: ${e.message}`))
  if (!valid) return
  const rich = async (kind, body) => {
    if (process.env.RICH === 'false' || !wa[kind]) return false
    try { sent.add(await wa[kind](m.chat, body, m)); db.log('kirim', kind, { isi: body }); return true } catch (e) { db.log('galat', `${kind}: ${e.message}`); return false }
  }
  const [, cmd = '', args = ''] = (prefixed ? text.slice(1) : `ai ${text}`).match(/^(\S*)\s*([\s\S]*)$/)
  const deliver = async x => {
    let timer
    const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error('waktu kirim habis (3 menit)')), 18e4) })
    try { sent.add(await Promise.race([wa.send(m.chat, x, m), limit])) } finally { clearTimeout(timer) }
  }
  const send = async x => {
    if (x.text) { await deliver(x); return db.log('kirim', 'Teks', { isi: x.text }) }
    const size = `${(x.data.length / 1e6).toFixed(1)} MB`
    db.log('kirim', `Mengunggah ${x.type}`, { file: x.fileName, ukuran: size })
    try { await deliver(x) } catch (e) {
      if (x.type === 'document') throw e
      db.log('galat', `Kirim ${x.type} gagal: ${e.message}`, { lanjut: 'dicoba ulang sebagai dokumen', jejak: e.stack })
      await deliver({ ...x, type: 'document' })
    }
    db.log('kirim', 'Media terkirim', { file: x.fileName, ukuran: size })
  }
  const tempFiles = new Set()
  let mediaNote = ''
  if (media) {
    try {
      const buf = await wa.download(m)
      const file = saveMedia(media, buf); tempFiles.add(file)
      mediaNote = mediaNoteOf(media, buf, file)
      db.log('media', `Media diterima: ${media.type}`, { file, ukuran: `${(buf.length / 1024).toFixed(1)} KB` })
    } catch (e) {
      db.log('galat', `Gagal unduh media: ${e.message}`)
      mediaNote = `Media (${media.type}) gagal diunduh: ${e.message}`
    }
  }
  // media pada pesan yang di-reply: unduh sekarang (hasilnya dipakai AI/plugin), unduh ulang lewat alat qmedia bila gagal
  let quotedNote = '', quotedFile = null
  const downloadQuotedMedia = async () => {
    if (quotedFile) return quotedFile
    if (!qMedia) throw new Error('Pesan yang di-reply tidak berisi media (gambar/video/audio/dokumen/stiker). Minta pengguna me-reply medianya lalu kirim ulang perintahnya.')
    if (!wa.downloadQuoted) throw new Error('Library WA ini tidak mendukung pengunduhan media yang di-reply')
    const buf = await wa.downloadQuoted(m, quotedRaw)
    const file = saveMedia(qMedia, buf); tempFiles.add(file)
    quotedFile = { ...qMedia, path: file, buffer: buf, note: mediaNoteOf(qMedia, buf, file) }
    quotedNote = quotedFile.note
    db.log('media', `Media direply terunduh: ${qMedia.type}`, { file, ukuran: `${(buf.length / 1024).toFixed(1)} KB` })
    return quotedFile
  }
  if (qMedia) {
    try { quotedNote = (await downloadQuotedMedia()).note }
    catch (e) {
      db.log('galat', `Gagal unduh media direply: ${e.message}`)
      quotedNote = `Media (${qMedia.type}${qMedia.mimetype ? ', ' + qMedia.mimetype : ''}) yang direply gagal diunduh: ${e.message}. Bila perlu, coba lagi dengan alat qmedia.`
    }
  }
  const c = { m, rich, markdown: async t => {
    if (hasTable(t) ? await rich('table', t) : await rich('markdown', t)) return
    await send({ text: toWA(flatTables(t)) })
  }, p: text[0], args, quoted: quotedOf(msg), media: mediaNote,
    get quotedMedia() { return quotedNote }, downloadQuoted: downloadQuotedMedia, reply: t => send({ text: t }),
    sendFile: (type, data, mimetype, fileName, caption) => send({ type, data, mimetype, fileName, caption }),
    http: T.http, log: db.log, cheerio, withPage: T.withPage, search: T.search, llm, tempFiles }
  const name = cmd.toLowerCase(), input = args || c.quoted
  db.log('perintah', text, { chat: m.chat, direply: c.quoted, media_direply: c.quotedMedia || undefined })
  try {
    const word = args.trim().toLowerCase()
    if (name === 'menu') await c.reply(menu(c.p))
    else if (name !== 'ai') return
    else if (/^mode(\s|$)/.test(word)) {
      if (!owner) return await c.reply('Hanya owner bot yang bisa mengubah mode.')
      const arg = word.split(/\s+/)[1]
      if (!arg) return await c.reply(box('Mode bot', `Sekarang: ${MODES[mode] || mode}\nUbah: ${c.p}ai mode self / owner / public`))
      if (!MODES[arg]) return await c.reply(box('Mode bot', 'Mode tidak dikenal. Pilih: self, owner, public.'))
      saveSettings({ MODE: arg })
      await c.reply(box('Mode bot', `Mode diubah ke ${MODES[arg]}.`))
    }
    else if (word === 'stop') { stop(m.chat); await c.reply('Tugas dihentikan.') }
    else if (/^(ya|tidak)[.!]*$/.test(word)) {
      if (/^ya/.test(word)) await take(m.chat).run()
      else { take(m.chat); const t = tasks.get(m.chat); tasks.delete(m.chat); deleteTemps(t?.tempFiles); await c.reply('Dibatalkan.') }
    } else await agent(c, args || (c.quotedMedia ? 'Tangani media yang aku reply: bila tidak ada tugas khusus, jelaskan media itu (jenis, isi teks dokumen bila ada)' : c.quoted ? 'Tanggapi pesan yang aku reply' : c.media ? 'Baca dan jelaskan media yang aku kirim.' : 'halo'))
  } catch (e) { db.log('galat', e.message, { jejak: e.stack }); await c.reply(box('Gagal', e.message.slice(0, 500))) }
  finally { if (!pending.has(m.chat)) deleteTemps(tempFiles) }
}

await F.loadAll()
writeTools()
// cek kelengkapan tiap start (murni Node.js, tanpa WhatsApp); device+OS dibanding data/device.json untuk tahu device lama/baru (pindah device/VPS)
let deviceRecord = null
try {
  deviceRecord = await runStartupCheck()
  state.device = deviceRecord.device
  state.check = deviceRecord.lastCheck
  const c = deviceRecord.lastCheck
  db.log('koneksi', c.isNewDevice ? 'Device baru terdeteksi, cek kelengkapan selesai' : 'Device lama, cek kelengkapan selesai', { device: describeDevice(deviceRecord.device), boot: `ke-${deviceRecord.boots}`, kurang: c.missing.join(', ') || '-', opsional: c.items.filter(i => i.status === 'missing' && !i.required).map(i => i.name).join(', ') || '-' })
  for (const i of c.items.filter(x => x.status === 'missing' && x.required)) db.log('galat', `Kurang: ${i.name}`, { detail: i.detail, fix: i.fix || '-' })
  for (const i of c.items.filter(x => x.status === 'warn')) db.log('koneksi', `Catatan: ${i.name}`, { detail: i.detail, saran: i.fix || '-' })
} catch (e) { db.log('galat', `Cek perangkat gagal: ${e.message}`) }
banner({ Library: process.env.WA_LIB || 'baileys', Model: process.env.FREEPI_MODEL || 'deepseek-v4.1-flash', Prefix: prefixes().join(' '), Plugin: [...F.plugins.keys()].join(', ') || '-', Log: process.env.LOG_LEVEL || 'normal', Device: deviceRecord ? describeDevice(deviceRecord.device) : '-', Check: deviceRecord ? (deviceRecord.lastCheck.missing.length ? `kurang: ${deviceRecord.lastCheck.missing.join(', ')}` : 'OK (wajib terpenuhi)') : 'gagal' })
const take = chat => {
  const p = pending.get(chat); pending.delete(chat)
  if (!p || p.exp < Date.now()) throw new Error('Permintaan sudah kedaluwarsa')
  return p
}
const stop = chat => { const t = tasks.get(chat); if (t) t.stop = true; tasks.delete(chat); pending.delete(chat) }
const mode = () => process.env.MODE || 'self'
dashboard(() => {
  const { chats, logs, days } = db.snapshot()
  return { ...state, lib: process.env.WA_LIB || 'baileys', chats, logs, days, today: db.day(), ram: process.memoryUsage().rss,
    plugins: [...F.plugins.values()].map(p => ({ name: p.name, desc: p.desc })),
    pending: [...pending].filter(([, p]) => p.exp > Date.now()).map(([chat, p]) => ({ chat, title: p.title, detail: p.detail })),
    tasks: [...tasks].map(([chat, t]) => ({ chat, text: t.text, step: t.step })),
    settings: { PREFIX: prefixes().join(''), FREEPI_MODEL: process.env.FREEPI_MODEL || 'deepseek-v4.1-flash', MAX_STEPS: process.env.MAX_STEPS || '10', RICH: process.env.RICH || 'true', MODE: mode(), OWNER: process.env.OWNER || '' } }
}, {
  approve: chat => { take(chat).run().catch(e => db.log('galat', e.message)); return 'Disetujui, sedang dijalankan' },
  reject: chat => { take(chat); const t = tasks.get(chat); tasks.delete(chat); deleteTemps(t?.tempFiles); return 'Ditolak' },
  stop: chat => { stop(chat); return 'Tugas dihentikan' },
  clear: chat => { db.reset(chat); return 'Riwayat dihapus' },
  code: name => { if (!F.plugins.has(name)) throw new Error('Fitur tidak ditemukan'); return fs.readFileSync(`plugins/${name}.js`, 'utf8') },
  remove: name => { if (!F.remove(name)) throw new Error('Fitur tidak ditemukan'); writeTools(); return 'Fitur dihapus' },
  settings: (_, v) => {
    const ok = { PREFIX: /^[^A-Za-z0-9\s]{1,10}$/, FREEPI_MODEL: /^[\w./:-]{2,80}$/, MAX_STEPS: /^([1-9]|[12]\d|30)$/, RICH: /^(true|false)$/, MODE: /^(self|owner|public)$/, OWNER: /^[\d\s,+()-]*$/ }
    for (const [k, re] of Object.entries(ok)) if (!re.test(v?.[k] ?? '')) throw new Error(`Nilai ${k} tidak valid`)
    const next = Object.fromEntries(Object.keys(ok).map(k => [k, String(v[k] ?? '').trim()]))
    saveSettings(next)
    return 'Pengaturan disimpan'
  }
})
wa = await connect({ lib: process.env.WA_LIB, onMessage: m => onMessage(m).catch(console.error),
  onState: (s, qr) => { state.status = s; state.qr = qr || ''; if (qr) qrcode.generate(qr, { small: true }); db.log('koneksi', s) } })
