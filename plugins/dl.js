export default {
  name: 'dl',
  desc: 'Unduh video TikTok, Instagram, dan Pinterest',
  usage: '<link TikTok/Instagram/Pinterest>',
  async run({ args, withPage, http, sendFile, reply, log = () => {} }) {
    const SITE = { tiktok: 'https://ssstik.io', instagram: 'https://snapsave.app' }
    const MAX_ITEMS = 10
    const MAX_PIN = 5

    const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    const PIN_REF = 'https://www.pinterest.com/'

    // pola tautan media: CDN populer + ekstensi file
    const HINT = 'cdn|token=|tikcdn|rapidcdn|fbcdn|scontent|instagram\\.com\\/v\\/|\\.mp4|\\.jpe?g|\\.webp|\\.png|\\.gif'
    const JUNK = '\\.(?:svg|css|js|ico|json|woff2?|html?|xml)'
    const PREVIEW = /(?:sprite|favicon|\blogo\b|avatar|profile_pic|thumbnail|preview|\/s\d{2,3}x\d{2,3}\/|_s\.(?:jpe?g|webp)|emoji)/i

    const MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4' }
    const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', mp4: 'mp4' }
    const TYPE = { jpeg: 'image', png: 'image', webp: 'image', gif: 'image', mp4: 'video' }

    const ascii = (u8, s, e) => {
      let out = ''
      for (let i = s; i < e; i++) out += String.fromCharCode(u8[i])
      return out
    }

    // tentukan format dari MAGIC BYTES, bukan content-type
    function sniff(input) {
      if (!input) return null
      const u8 = input instanceof Uint8Array ? input : new Uint8Array(input)
      if (u8.length < 16) return null
      if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return 'jpeg'          // FF D8 FF
      if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return 'png' // 89 50 4E 47
      if (ascii(u8, 0, 4) === 'RIFF' && ascii(u8, 8, 12) === 'WEBP') return 'webp'    // RIFF....WEBP
      if (ascii(u8, 0, 4) === 'GIF8') return 'gif'                                    // GIF89a/GIF87a
      if (ascii(u8, 4, 8) === 'ftyp') return 'mp4'                                    // ISO-BMFF
      return null
    }

    // HTML/JSON menyimpan URL dengan escape \/ , \u002F , &amp;
    const UNESCAPE = s => String(s || '')
      .replace(/\\u002[fF]/g, '/')
      .replace(/\\\//g, '/')
      .replace(/\\u0026/g, '&')
      .replace(/&amp;/g, '&')

    // resolusi dari pola _720w.mp4 / _480w.mp4
    const pinRes = u => {
      const m = /_(\d{2,4})w\./i.exec(u)
      return m ? Number(m[1]) : 0
    }

    function pinCandidates(html) {
      const text = UNESCAPE(html)
      const cls = '[^\\s"\'`<>\\\\]'
      const grab = re => {
        const out = []
        let m
        while ((m = re.exec(text))) out.push(m[0])
        return out
      }
      // 1) expMp4 apa pun (utamakan _720w dan resolusi tertinggi)
      const exp = grab(new RegExp(`https?:\\/\\/${cls}*?\\/videos\\/iht\\/expMp4\\/${cls}+?\\.mp4`, 'gi'))
      // 2) mp4 lain di domain pinimg.com
      const cdn = grab(new RegExp(`https?:\\/\\/${cls}*?pinimg\\.com${cls}*?\\.mp4`, 'gi'))
      // 3) m3u8 sebagai cadangan
      const hls = grab(new RegExp(`https?:\\/\\/${cls}*?\\/videos\\/iht\\/hls\\/${cls}*?\\.m3u8`, 'gi'))

      const dedupe = list => {
        const seen = new Set()
        const out = []
        for (const u of list) {
          if (seen.has(u)) continue
          seen.add(u)
          out.push(u)
        }
        return out
      }
      const order = list => list
        .map((u, i) => ({ u, i }))
        .sort((a, b) => pinRes(b.u) - pinRes(a.u) || a.i - b.i)
        .map(x => x.u)

      const merged = [...order(dedupe(exp)), ...order(dedupe(cdn)), ...dedupe(hls)]
      return dedupe(merged)
    }

    function pinOgImage(html) {
      const text = UNESCAPE(html)
      const res = [
        /<meta[^>]+(?:property|name)=["']og:image(?::secure_url)?["'][^>]*?content=["']([^"']+)["']/i,
        /<meta[^>]+content=["']([^"']+)["'][^>]*?(?:property|name)=["']og:image(?::secure_url)?["']/i
      ]
      for (const re of res) {
        const m = re.exec(text)
        if (m) return m[1]
      }
      return ''
    }

    const link = String(args || '').trim()
    const host = URL.canParse(link) ? new URL(link).hostname.toLowerCase() : ''
    const kind = /(^|\.)tiktok\.com$/.test(host) ? 'tiktok'
      : /(^|\.)instagram\.com$/.test(host) ? 'instagram'
        : /(^|\.)pin\.it$/.test(host) || /(^|\.)pinterest\.[a-z]{2,}(?:\.[a-z]{2,})?$/.test(host) ? 'pinterest'
          : null
    if (!kind) return reply('Kirim link TikTok, Instagram, atau Pinterest yang valid.')

    const deliver = async files => {
      const stamp = Date.now()
      for (let i = 0; i < files.length; i++) {
        const { buf, fmt } = files[i]
        const caption = files.length > 1 ? `${i + 1}/${files.length} • Selesai diunduh` : 'Selesai diunduh'
        await sendFile(TYPE[fmt], buf, MIME[fmt], `${kind}-${stamp}-${i + 1}.${EXT[fmt]}`, caption)
      }
    }

    // ---------- PINTEREST: cukup http.get HTML pin, tanpa situs downloader ----------
    if (kind === 'pinterest') {
      log('unduh', 'Mengambil halaman pin Pinterest', { link })
      let html = ''
      try {
        const r = await http.get(link, {
          responseType: 'text',
          maxContentLength: 40e6,
          maxRedirects: 10,
          timeout: 45000,
          headers: {
            'user-agent': UA,
            accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'accept-language': 'en-US,en;q=0.9,id;q=0.8'
          }
        })
        html = typeof r.data === 'string' ? r.data : String(r.data || '')
      } catch (e) {
        throw new Error(`Gagal membuka halaman Pinterest: ${String((e && e.message) || e)}`)
      }
      if (!html) throw new Error('Video Pinterest tidak ditemukan (pin mungkin berupa gambar atau privat)')

      const cands = pinCandidates(html)
      log('unduh', 'Kandidat video Pinterest', { jumlah: cands.length })

      const files = []
      for (const url of cands) {
        if (files.length >= MAX_PIN) break
        try {
          const r = await http.get(url, {
            responseType: 'arraybuffer',
            maxContentLength: 100e6,
            timeout: 60000,
            headers: { referer: PIN_REF, 'user-agent': UA, accept: '*/*' }
          })
          const buf = Buffer.from(r.data)
          if (!buf.length) throw new Error('isi kosong')
          const fmt = sniff(buf)
          if (!fmt) {
            log('unduh', 'Lewati kandidat Pinterest tak dikenal', { url })
            continue
          }
          files.push({ buf, fmt })
          log('unduh', 'Media Pinterest terunduh', { fmt, ukuran: `${(buf.length / 1e6).toFixed(2)} MB` })
        } catch (e) {
          log('unduh', 'Gagal mengunduh kandidat Pinterest', { url, err: String((e && e.message) || e) })
        }
      }
      if (files.length) return deliver(files)

      // tidak ada video valid → mungkin pin gambar
      const pic = pinOgImage(html)
      if (pic) {
        try {
          const r = await http.get(pic, {
            responseType: 'arraybuffer',
            maxContentLength: 60e6,
            timeout: 45000,
            headers: { referer: PIN_REF, 'user-agent': UA, accept: 'image/*,*/*' }
          })
          const buf = Buffer.from(r.data)
          const fmt = sniff(buf)
          if (buf.length && fmt && TYPE[fmt] === 'image') {
            await sendFile('image', buf, MIME[fmt], `pinterest-${Date.now()}-1.${EXT[fmt]}`, 'Pin ini berupa gambar, bukan video')
            return
          }
        } catch (e) {
          log('unduh', 'Gagal mengunduh gambar pin', { err: String((e && e.message) || e) })
        }
      }
      throw new Error('Video Pinterest tidak ditemukan (pin mungkin berupa gambar atau privat)')
    }

    // ---------- INSTAGRAM: ambil media langsung tanpa login (video diutamakan) ----------
    if (kind === 'instagram') {
      const IG_REF = 'https://www.instagram.com/'
      const IG_APP = 'Instagram 275.0.0.27.98 Android'
      const IG_BAD = /(?:sprite|profile_pic|avatar|s150x150|emoji)/i
      const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

      const shortcodeOf = u => {
        const m = /(?:^|\/)(?:p|reel|reels|tv|share)\/([A-Za-z0-9_-]{5,})/.exec(String(u || ''))
        return m ? m[1] : ''
      }

      const idOfShortcode = sc => {
        let n = 0n
        for (const ch of String(sc || '')) {
          const i = ALPHA.indexOf(ch)
          if (i < 0) return ''
          n = n * 64n + BigInt(i)
        }
        return n > 0n ? n.toString() : ''
      }

      const cleanIg = list => {
        const seen = new Set()
        const out = []
        for (const raw of list) {
          if (!raw) continue
          const url = String(raw).trim()
          if (!/^https?:\/\//i.test(url)) continue
          if (IG_BAD.test(url)) continue
          if (seen.has(url)) continue
          seen.add(url)
          out.push(url)
          if (out.length >= MAX_ITEMS) break
        }
        return out
      }

      // a) video: video_url JSON dulu, lalu pola /v/....mp4
      const igVideos = html => {
        const text = UNESCAPE(html)
        const out = []
        let m
        const re1 = /"video_url":"(https:[^"]+?\.mp4[^"]*)"/g
        while ((m = re1.exec(text))) out.push(m[1])
        const re2 = /https:[^\s"'\\]+?\/v\/[^\s"'\\]+?\.mp4[^\s"'\\]*/g
        while ((m = re2.exec(text))) out.push(m[0])
        return cleanIg(out)
      }

      // b) gambar fallback: display_url lalu cdninstagram
      const igImages = html => {
        const text = UNESCAPE(html)
        const out = []
        let m
        const re1 = /"display_url":"(https:[^"]+)"/g
        while ((m = re1.exec(text))) out.push(m[1])
        const re2 = /https:[^\s"'\\]*?cdninstagram\.com[^\s"'\\]*?\.(?:jpe?g|webp)/g
        while ((m = re2.exec(text))) out.push(m[0])
        return cleanIg(out)
      }

      const igFetchFile = async url => {
        const r = await http.get(url, {
          responseType: 'arraybuffer',
          maxContentLength: 120e6,
          timeout: 60000,
          headers: { referer: IG_REF, 'user-agent': UA, accept: '*/*' }
        })
        const buf = Buffer.from(r.data)
        if (!buf.length) throw new Error('isi kosong')
        const fmt = sniff(buf)
        if (!fmt) throw new Error('format tidak dikenali')
        return { buf, fmt }
      }

      const igDownload = async (urls, max) => {
        const files = []
        for (const url of urls) {
          if (files.length >= max) break
          try {
            const f = await igFetchFile(url)
            files.push(f)
            log('unduh', 'Media Instagram terunduh', { fmt: f.fmt, ukuran: `${(f.buf.length / 1e6).toFixed(2)} MB` })
          } catch (e) {
            log('unduh', 'Gagal mengunduh kandidat Instagram', { url: String(url).slice(0, 120), err: String((e && e.message) || e) })
          }
        }
        return files
      }

      // 1) resolve link /share/ secara manual
      const resolveIg = async start => {
        let cur = start
        for (let i = 0; i < 10; i++) {
          let loc = ''
          try {
            const r = await http.get(cur, {
              responseType: 'text',
              maxContentLength: 40e6,
              maxRedirects: 0,
              timeout: 45000,
              headers: {
                'user-agent': UA,
                accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'accept-language': 'en-US,en;q=0.9'
              }
            })
            loc = (r && r.headers && (r.headers.location || r.headers.Location)) || ''
          } catch (e) {
            const resp = e && e.response
            loc = (resp && resp.headers && (resp.headers.location || resp.headers.Location)) || ''
            if (!loc) break
          }
          if (!loc) break
          let next = ''
          try { next = new URL(loc, cur).href } catch { break }
          if (!next || next === cur) break
          cur = next
        }
        return cur
      }

      let shortcode = shortcodeOf(link)
      if (/\/share\//i.test(link) || !shortcode) {
        try {
          const finalUrl = await resolveIg(link)
          const sc2 = shortcodeOf(finalUrl)
          if (sc2) shortcode = sc2
          log('unduh', 'Link Instagram di-resolve', { final: finalUrl.slice(0, 160), shortcode })
        } catch (e) {
          log('unduh', 'Gagal me-resolve link Instagram', { err: String((e && e.message) || e) })
        }
      }

      if (!shortcode) {
        log('unduh', 'Shortcode Instagram tidak terbaca, memakai snapsave.app', { link })
      } else {
        log('unduh', 'Shortcode Instagram', { shortcode })

        // 2) embed captioned
        let embedHtml = ''
        try {
          const r = await http.get(`https://www.instagram.com/p/${shortcode}/embed/captioned/`, {
            responseType: 'text',
            maxContentLength: 40e6,
            timeout: 45000,
            headers: {
              'user-agent': UA,
              accept: 'text/html',
              'accept-language': 'en-US,en;q=0.9',
              referer: IG_REF
            }
          })
          embedHtml = typeof r.data === 'string' ? r.data : String(r.data || '')
          log('unduh', 'Sumber Instagram: embed captioned', { panjang: embedHtml.length })
        } catch (e) {
          log('unduh', 'Embed Instagram gagal', { err: String((e && e.message) || e) })
        }

        let files = []
        const vids = igVideos(embedHtml)
        const pics = igImages(embedHtml)
        log('unduh', 'Kandidat media Instagram dari embed', { video: vids.length, gambar: pics.length })

        if (vids.length) files = await igDownload(vids, MAX_ITEMS)
        if (!files.length && pics.length) {
          log('unduh', 'Instagram: tidak ada video valid, mencoba gambar', { gambar: pics.length })
          files = await igDownload(pics, MAX_ITEMS)
        }

        // 5) fallback API publik
        if (!files.length) {
          const midFromHtml = (/"media_id"\s*:\s*"(\d{6,})"/.exec(UNESCAPE(embedHtml)) || [])[1] || ''
          const mid = midFromHtml || idOfShortcode(shortcode)
          log('unduh', 'Sumber Instagram: coba API publik', { mediaId: mid || '-' })

          if (mid) {
            const apis = [
              `https://i.instagram.com/api/v1/media/${mid}/info/`,
              `https://www.instagram.com/api/v1/media/${mid}/info/`
            ]
            for (const api of apis) {
              if (files.length) break
              try {
                const r = await http.get(api, {
                  responseType: 'json',
                  maxContentLength: 40e6,
                  timeout: 45000,
                  headers: {
                    'user-agent': IG_APP,
                    'x-ig-app-id': '936619743392459',
                    'accept-language': 'en-US,en;q=0.9',
                    accept: '*/*',
                    referer: IG_REF
                  }
                })
                const items = (r.data && r.data.items) || []
                const apiVid = []
                const apiPic = []
                for (const it of items) {
                  const car = Array.isArray(it && it.carousel_media) && it.carousel_media.length ? it.carousel_media : [it]
                  for (const cm of car) {
                    const v = cm && cm.video_versions && cm.video_versions[0] && cm.video_versions[0].url
                    if (v) apiVid.push(v)
                  }
                  for (const cm of car) {
                    const v = cm && cm.video_versions && cm.video_versions[0] && cm.video_versions[0].url
                    if (v) continue
                    const iv = cm && cm.image_versions2 && cm.image_versions2.candidates && cm.image_versions2.candidates[0] && cm.image_versions2.candidates[0].url
                    if (iv) apiPic.push(iv)
                  }
                }
                log('unduh', 'Kandidat media Instagram dari API', { video: apiVid.length, gambar: apiPic.length })
                if (apiVid.length) files = await igDownload(cleanIg(apiVid), MAX_ITEMS)
                if (!files.length && apiPic.length) files = await igDownload(cleanIg(apiPic), MAX_ITEMS)
              } catch (e) {
                log('unduh', 'API Instagram gagal', { api, err: String((e && e.message) || e) })
              }
            }
          }

          // coba endpoint ?__a=1&__d=dis
          if (!files.length) {
            try {
              const r = await http.get(`https://www.instagram.com/p/${shortcode}/?__a=1&__d=dis`, {
                responseType: 'text',
                maxContentLength: 40e6,
                timeout: 45000,
                headers: {
                  'user-agent': UA,
                  accept: 'application/json,text/plain,*/*',
                  'accept-language': 'en-US,en;q=0.9',
                  'x-ig-app-id': '936619743392459',
                  referer: IG_REF
                }
              })
              const body = typeof r.data === 'string' ? r.data : ''
              const v2 = igVideos(body)
              log('unduh', 'Kandidat media Instagram dari ?__a=1', { video: v2.length })
              if (v2.length) files = await igDownload(v2, MAX_ITEMS)
              if (!files.length) {
                const p2 = igImages(body)
                if (p2.length) files = await igDownload(p2, MAX_ITEMS)
              }
            } catch (e) {
              log('unduh', 'Endpoint ?__a=1 gagal', { err: String((e && e.message) || e) })
            }
          }
        }

        if (files.length) {
          log('unduh', 'Instagram: media siap dikirim', { jumlah: files.length, video: files.filter(f => f.fmt === 'mp4').length })
          return deliver(files)
        }
        log('unduh', 'Jalur langsung Instagram gagal, memakai snapsave.app sebagai cadangan', { shortcode })
      }
    }

    // ---------- TIKTOK & INSTAGRAM: alur lama (cadangan terakhir untuk Instagram) ----------
    try {
      const site = SITE[kind]
      const siteHost = new URL(site).hostname.replace(/^www\./, '').toLowerCase()
      log('unduh', `Membuka ${site}`, { link })

      const found = await withPage(async p => {
        await p.goto(site, { waitUntil: 'domcontentloaded' })
        const input = p.locator('input[type=text]:visible, input[type=url]:visible').first()
        await input.waitFor({ state: 'visible', timeout: 30000 })
        await input.fill(link)
        await input.press('Enter')

        const grab = async () => {
          try {
            return await p.evaluate(({ hint, junk }) => {
              const re = new RegExp(hint, 'i')
              const bad = new RegExp(junk, 'i')
              const out = []
              const els = document.querySelectorAll('img[src], a[href], source[src], video[src], video[poster]')
              for (const el of els) {
                const raw = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('poster') || ''
                if (!raw || /^(?:data|blob|javascript|about):/i.test(raw)) continue
                let abs
                try { abs = new URL(raw, location.href).href } catch { continue }
                if (!/^https?:/i.test(abs)) continue
                if (bad.test(abs)) continue
                if (!re.test(abs)) continue
                out.push(abs)
              }
              return out
            }, { hint: HINT, junk: JUNK })
          } catch { return [] }
        }

        const deadline = Date.now() + 45000
        let list = []
        let clicked = false
        while (Date.now() < deadline) {
          list = await grab()
          if (list.length) break
          if (!clicked && Date.now() > deadline - 33000) {
            clicked = true
            try {
              const btn = p.locator('button:has-text("Download"), button[type=submit], form button').first()
              if (await btn.count()) await btn.click({ timeout: 5000 }).catch(() => {})
            } catch {}
          }
          await p.waitForTimeout(800)
        }
        // beri waktu item carousel/lazy termuat, lalu ambil ulang
        if (list.length) {
          await p.waitForTimeout(2500)
          list = list.concat(await grab())
        }
        return list
      })

      // normalisasi: absolut, buang URL halaman situs & duplikat
      const seen = new Set()
      const all = []
      for (const raw of found) {
        let href
        try { href = new URL(raw).href } catch { continue }
        let h = ''
        try { h = new URL(href).hostname.replace(/^www\./, '').toLowerCase() } catch { continue }
        if (!h || h === siteHost) continue
        if (seen.has(href)) continue
        seen.add(href)
        all.push(href)
      }
      const clean = all.filter(u => !PREVIEW.test(u))
      const media = (clean.length ? clean : all).slice(0, MAX_ITEMS * 2)
      if (!media.length) throw new Error(`Tidak ada media ditemukan di halaman hasil ${site}. Situs mungkin berubah atau link tidak valid.`)
      log('unduh', 'Tautan media terkumpul', { jumlah: media.length })

      // Instagram: longgarkan batas unduh agar video (yang biasanya muncul setelah
      // beberapa gambar carousel) tetap ikut terunduh sebelum difilter.
      const downloadLimit = kind === 'instagram' ? MAX_ITEMS * 2 : MAX_ITEMS

      // unduh berurutan, verifikasi tipe lewat magic bytes
      const files = []
      for (const url of media) {
        if (files.length >= downloadLimit) break
        try {
          const r = await http.get(url, {
            responseType: 'arraybuffer',
            maxContentLength: 80e6,
            timeout: 45000,
            headers: {
              referer: `${site}/`,
              'user-agent': UA,
              accept: '*/*'
            }
          })
          const buf = Buffer.from(r.data)
          if (!buf.length) throw new Error('isi kosong')
          const fmt = sniff(buf)
          if (!fmt) {
            log('unduh', 'Lewati media tak dikenal', { url })
            continue
          }
          files.push({ buf, fmt })
          log('unduh', 'Media terunduh', { fmt, ukuran: `${(buf.length / 1e6).toFixed(2)} MB` })
        } catch (e) {
          log('unduh', 'Gagal mengunduh media', { url, err: String((e && e.message) || e) })
        }
      }
      if (!files.length) throw new Error('Media ditemukan tetapi tidak ada yang bisa diunduh (format tidak dikenali).')

      // Instagram: utamakan video. Gambar hanya dikirim jika tidak ada video sama sekali.
      let picked = files
      if (kind === 'instagram') {
        const videos = files.filter(f => f.fmt === 'mp4')
        if (videos.length) {
          picked = videos.slice(0, MAX_ITEMS)
          log('unduh', 'Instagram: hanya video yang dikirim', { video: picked.length, total: files.length })
        } else {
          picked = files.slice(0, MAX_ITEMS)
          log('unduh', 'Instagram: tidak ada video, mengirim gambar', { gambar: picked.length })
        }
      }

      await deliver(picked)
    } catch (e) {
      if (kind === 'instagram') {
        log('unduh', 'Cadangan snapsave.app gagal', { err: String((e && e.message) || e) })
        throw new Error('Gagal mengambil media Instagram (post privat/butuh login atau link tidak valid)')
      }
      throw e
    }
  }
}