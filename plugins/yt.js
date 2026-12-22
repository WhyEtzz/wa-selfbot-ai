export default {
  name: 'yt',
  desc: 'Unduh video atau audio dari YouTube memakai yt-dlp lokal (tools/yt-dlp.exe) dan ffmpeg',
  usage: 'yt <url youtube | judul> [audio|mp3|lagu|music] [video] [144p|240p|360p|480p|720p|1080p|1440p|2160p]',
  async run({ args, reply, sendFile, log = () => {} }) {
    const { execFile } = await import('node:child_process')
    const fsp = await import('node:fs/promises')
    const path = await import('node:path')

    const CWD = typeof process !== 'undefined' && typeof process.cwd === 'function' ? process.cwd() : '.'
    const FFMPEG_DIR = 'C:\\ffmpeg\\bin'
    const TIMEOUT = 10 * 60 * 1000
    const META_TIMEOUT = 90 * 1000
    const MAX_VIDEO = 100 * 1024 * 1024
    const HEIGHTS = [144, 240, 360, 480, 720, 1080, 1440, 2160]
    const AUDIO_WORDS = new Set(['audio', 'mp3', 'lagu', 'music', 'musik', 'song'])
    const VIDEO_WORDS = new Set(['video', 'vidio', 'mp4', 'vid'])
    const YT_RE = /(?:youtube\.com|youtu\.be|music\.youtube\.com)/i

    const DIR = path.resolve(CWD, 'data', 'media')

    let BIN = path.resolve(CWD, 'tools', 'yt-dlp.exe')
    const candidates = [BIN, path.resolve(CWD, '..', 'tools', 'yt-dlp.exe'), path.resolve(CWD, 'tools', 'yt-dlp')]
    let found = ''
    for (const p of candidates) {
      try {
        await fsp.access(p)
        found = p
        break
      } catch {}
    }
    if (!found) {
      return reply('yt-dlp tidak ditemukan (tools/yt-dlp.exe). Pastikan binary sudah terpasang.')
    }
    BIN = found

    const raw = String(args || '').trim()
    if (!raw) {
      return reply(
        'Format: yt <url youtube | judul> [audio|lagu|music] [video] [360p|720p|1080p]\n' +
        'Contoh:\n' +
        '• yt https://youtu.be/xxxxxxxx\n' +
        '• yt dewa 19 kangen audio\n' +
        '• yt https://youtu.be/xxxxxxxx 720p'
      )
    }

    const errLine = s => {
      const lines = String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean)
      const errs = lines.filter(l => /error|unable|failed|invalid/i.test(l))
      const line = errs.length ? errs[errs.length - 1] : (lines[lines.length - 1] || '')
      return line.slice(0, 300)
    }

    const fmtDur = s => {
      const n = Math.round(Number(s))
      if (!Number.isFinite(n) || n <= 0) return ''
      const h = Math.floor(n / 3600)
      const m = Math.floor((n % 3600) / 60)
      const sec = n % 60
      const p = v => String(v).padStart(2, '0')
      return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`
    }

    // ---------- parsing argumen ----------
    const tokens = raw.split(/\s+/).filter(Boolean)
    let mode = ''
    let height = 0
    let url = ''
    const words = []

    for (const t of tokens) {
      const low = t.toLowerCase()
      if (AUDIO_WORDS.has(low)) {
        mode = 'audio'
        continue
      }
      if (VIDEO_WORDS.has(low)) {
        if (!mode) mode = 'video'
        continue
      }
      const m = /^(\d{3,4})p?$/.exec(low)
      if (m && HEIGHTS.includes(Number(m[1]))) {
        height = Number(m[1])
        continue
      }
      if (!url && YT_RE.test(t)) {
        url = t
        continue
      }
      words.push(t)
    }

    if (!mode) mode = 'video'
    if (!height) height = 360

    const keyword = words.join(' ').trim()
    if (!url && !keyword) {
      return reply('Masukkan URL YouTube atau kata kunci pencarian. Contoh: yt dewa 19 kangen audio')
    }

    let target = url || `ytsearch1:${keyword}`
    if (url && !/^https?:\/\//i.test(url)) target = `https://${url}`

    log('yt', 'Mulai permintaan', { target: target.slice(0, 160), mode, height })

    const exec = (argv, timeout, bin) => new Promise(resolve => {
      execFile(
        bin || BIN,
        argv,
        { timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
        (err, stdout, stderr) => {
          const timedOut = !!(err && (err.killed || err.signal))
          const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0
          resolve({ code, timedOut, stdout: String(stdout || ''), stderr: String(stderr || '') })
        }
      )
    })

    // ---------- metadata ----------
    let meta = null
    const metaRes = await exec(
      ['--no-playlist', '--no-warnings', '--dump-single-json', target],
      META_TIMEOUT
    )
    if (metaRes.code === 0 && metaRes.stdout.trim()) {
      try {
        meta = JSON.parse(metaRes.stdout.trim())
      } catch {
        const line = metaRes.stdout.split(/\r?\n/).find(l => l.trim().startsWith('{'))
        if (line) {
          try { meta = JSON.parse(line) } catch {}
        }
      }
    }
    if (meta && typeof meta === 'object' && meta.entries && meta.entries[0]) meta = meta.entries[0]

    if (metaRes.timedOut) {
      return reply('Gagal: pengambilan informasi video melebihi batas waktu. Coba lagi nanti.')
    }
    if (!meta) {
      log('yt', 'Metadata gagal, mencoba unduh langsung', { err: errLine(metaRes.stderr).slice(0, 160) })
    }

    const title = String((meta && meta.title) || keyword || url || 'video').replace(/[\r\n]+/g, ' ').trim()
    const duration = fmtDur(meta && meta.duration)
    const uploader = String((meta && meta.uploader) || '').replace(/[\r\n]+/g, ' ').trim()

    try {
      await fsp.mkdir(DIR, { recursive: true })
    } catch (e) {
      return reply(`Gagal menyiapkan folder unduhan: ${String((e && e.message) || e).slice(0, 200)}`)
    }

    const modeLabel = mode === 'audio' ? 'audio' : `${height}p`
    try {
      await reply(`Mengunduh: ${title} (${mode === 'audio' ? 'audio' : `video ${height}p`})`)
    } catch {}

    const outTpl = path.join(DIR, '%(title).80s.%(ext)s')
    const baseArgs = [
      '--ffmpeg-location', FFMPEG_DIR,
      '--no-playlist',
      '--no-warnings',
      '--no-part',
      '--print', 'after_move:filepath',
      '-o', outTpl
    ]

    const buildArgs = () => mode === 'audio'
      ? ['-x', '--audio-format', 'mp3', '--audio-quality', '0', ...baseArgs, target]
      : [
          '-f', `bv*[height<=${height}]+ba/b[height<=${height}]/b`,
          '-S', `res:${height}`,
          '--merge-output-format', 'mp4',
          ...baseArgs,
          target
        ]

    const startMs = Date.now()
    let dl = await exec(buildArgs(), TIMEOUT)

    // versi yt-dlp lama mungkin tidak mengenal --print after_move
    if (dl.code !== 0 && !dl.timedOut && /print/i.test(dl.stderr) && /(invalid|unknown|unrecognized)/i.test(dl.stderr)) {
      log('yt', 'Ulangi tanpa --print after_move', {})
      const retry = buildArgs().filter((a, i, arr) => {
        if (a === '--print') return false
        if (arr[i - 1] === '--print') return false
        return true
      })
      dl = await exec(retry, TIMEOUT)
    }

    if (dl.timedOut) {
      return reply('Gagal: unduhan melebihi batas waktu 10 menit. Coba resolusi lebih rendah atau judul lain.')
    }

    if (dl.code !== 0) {
      const last = errLine(dl.stderr) || errLine(dl.stdout)
      if (!meta && !url) {
        return reply(`Tidak ada hasil untuk "${keyword}". Coba kata kunci lain yang lebih spesifik.`)
      }
      return reply(
        `Gagal mengunduh: ${last || 'yt-dlp keluar dengan kode ' + dl.code}\n` +
        'Saran: coba resolusi lain (mis. 360p), mode audio, atau periksa kembali URL-nya.'
      )
    }

    // ---------- cari berkas hasil ----------
    const wantExt = mode === 'audio' ? '.mp3' : '.mp4'
    let file = ''

    const printed = String(dl.stdout || '')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)

    for (let i = printed.length - 1; i >= 0; i--) {
      const line = printed[i]
      if (!line || /[\r\n]/.test(line)) continue
      try {
        const st = await fsp.stat(line)
        if (st.isFile()) {
          file = line
          break
        }
      } catch {}
    }

    if (!file) {
      try {
        const names = await fsp.readdir(DIR)
        let best = null
        for (const n of names) {
          if (!n.toLowerCase().endsWith(wantExt)) continue
          const p = path.join(DIR, n)
          const st = await fsp.stat(p).catch(() => null)
          if (!st || !st.isFile()) continue
          if (st.mtimeMs < startMs - 5000) continue
          if (!best || st.mtimeMs > best.mtimeMs) best = { p, mtimeMs: st.mtimeMs }
        }
        if (best) file = best.p
      } catch (e) {
        log('yt', 'Gagal membaca folder media', { err: String((e && e.message) || e) })
      }
    }

    if (!file) {
      return reply('Gagal: proses selesai tetapi berkas hasil tidak ditemukan. Coba lagi dengan resolusi lain.')
    }

    let stat = null
    try {
      stat = await fsp.stat(file)
    } catch {}

    if (mode !== 'audio' && stat && stat.size > MAX_VIDEO) {
      await fsp.unlink(file).catch(() => {})
      return reply(
        `File terlalu besar (${(stat.size / 1e6).toFixed(1)} MB, batas 100 MB).\n` +
        'Saran: minta resolusi lebih rendah, mis. "720p" atau "360p".'
      )
    }

    let buf = null
    try {
      buf = await fsp.readFile(file)
    } catch (e) {
      await fsp.unlink(file).catch(() => {})
      return reply(`Gagal membaca berkas hasil: ${String((e && e.message) || e).slice(0, 200)}`)
    }

    if (!buf || !buf.length) {
      await fsp.unlink(file).catch(() => {})
      return reply('Gagal: berkas hasil kosong. Coba lagi atau pilih resolusi lain.')
    }

    const safeBase = (title.replace(/[\\/:*?"<>|\r\n]/g, '_').trim() || 'youtube').slice(0, 80)
    const fileName = `${safeBase}${mode === 'audio' ? '.mp3' : '.mp4'}`
    const caption = `🎬 ${title}\n⏱ ${duration || '-'}\n📺 ${mode === 'audio' ? 'audio' : modeLabel}`

    try {
      if (mode === 'audio') {
        try {
          await sendFile('audio', buf, 'audio/mpeg', fileName, caption)
        } catch (e) {
          log('yt', 'Kirim sebagai audio gagal, fallback dokumen', { err: String((e && e.message) || e) })
          await sendFile('document', buf, 'audio/mpeg', fileName, caption)
        }
      } else {
        await sendFile('video', buf, 'video/mp4', fileName, caption)
      }
      log('yt', 'Terkirim', {
        mode,
        height: mode === 'audio' ? undefined : height,
        uploader: uploader || undefined,
        ukuran: `${(buf.length / 1e6).toFixed(2)} MB`
      })
    } catch (e) {
      return reply(`Media berhasil diunduh tetapi gagal dikirim: ${String((e && e.message) || e).slice(0, 200)}`)
    } finally {
      await fsp.unlink(file).catch(() => {})
    }
  }
}