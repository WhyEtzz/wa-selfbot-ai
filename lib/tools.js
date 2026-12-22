import axios from 'axios'
import * as cheerio from 'cheerio'
import { chromium } from 'playwright'
import { exec } from 'node:child_process'
import os from 'node:os'
import { statfsSync } from 'node:fs'
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140 Safari/537.36'
export const http = axios.create({ headers: { 'User-Agent': UA }, timeout: 30000 })

export async function withPage(fn) {
  const b = await chromium.launch()
  try { const p = await b.newPage({ userAgent: UA }); p.setDefaultTimeout(45000); return await fn(p) }
  finally { await b.close() }
}
const publicUrl = u => {
  const x = new URL(u)
  if (!/^https?:$/.test(x.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[|172\.(1[6-9]|2\d|3[01])\.)/.test(x.hostname)) throw new Error('URL lokal/tidak valid ditolak')
  return x.href
}
export const browse = url => withPage(async p => {
  await p.goto(publicUrl(url), { waitUntil: 'domcontentloaded' })
  return (await p.innerText('body')).slice(0, 6000)
})
// --- pencarian web multi-sumber: satu sumber gagal (cert/captcha/429) tidak menggagalkan yang lain ---
const cleanTxt = s => String(s || '').replace(/\s+/g, ' ').trim()
const ddgLink = (href, base) => {
  try { const u = new URL(href, base); return u.searchParams.get('uddg') || u.href } catch { return href || '' }
}
const bingLink = href => {
  try {
    const raw = new URL(href).searchParams.get('u') || ''
    if (/^a1/.test(raw)) { const dec = Buffer.from(raw.slice(2), 'base64').toString('utf8'); if (/^https?:\/\//.test(dec)) return dec }
  } catch {}
  return href || ''
}
const dedupeKey = u => {
  try { const x = new URL(u); return `${x.hostname}${x.pathname.replace(/\/$/, '')}`.toLowerCase() } catch { return String(u).toLowerCase().trim() }
}
// "perbandingan A vs B" / "bandingkan A dan B" -> [A, B]; query biasa -> null
function cmpParts(q) {
  const raw = cleanTxt(q)
  const stripped = raw.replace(/^(perbandingan|bandingkan|perbedaan|adu|compare)\s+/i, '')
  if (stripped === raw && !/\b(vs|versus|dibandingkan)\b/i.test(raw)) return null
  const m = stripped.match(/^(.+?)\s+(?:vs|versus|dibandingkan dengan|dibandingkan|dengan|dan)\s+(.+)$/i)
  if (!m) return null
  const left = m[1].replace(/\s+(spesifikasi|harga).*$/i, '').trim()
  const right = m[2].replace(/\s+(mana yang\b.*|lebih baik|terbaik|spesifikasi|harga).*$/i, '').trim()
  return left.length > 1 && right.length > 1 ? [left, right] : null
}
// rencana pencarian: mode perbandingan mengutamakan spesifikasi per perangkat + saringan token nama perangkat
function searchPlan(q) {
  const parts = cmpParts(q)
  if (!parts) return { queries: [q], terms: null }
  const [a, b] = parts
  const terms = [...new Set([a, b].flatMap(x => x.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 || /^\d+$/.test(w))))]
  return { terms, queries: [...new Set([`${a} spesifikasi harga`, `${b} spesifikasi harga`, `${a} vs ${b} spesifikasi`, `${a} vs ${b} harga terbaru`, q])] }
}
const fetchText = async url => { const { data } = await http.get(url, { responseType: 'text', timeout: 15000, validateStatus: st => st === 200 }); return String(data || '') }
const SOURCES = [
  { name: 'Bing', run: async q => { const $ = cheerio.load(await fetchText(`https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=id`)); return $('li.b_algo').map((_, el) => { const a = $(el).find('h2 a').first(); return { title: cleanTxt(a.text()), url: bingLink(a.attr('href')), snip: cleanTxt($(el).find('p').first().text()) } }).get() } },
  { name: 'DDG', run: async q => { const $ = cheerio.load(await fetchText(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=id-id`)); return $('.result').map((_, el) => { const a = $(el).find('.result__a').first(); return { title: cleanTxt(a.text()), url: ddgLink(a.attr('href'), 'https://html.duckduckgo.com'), snip: cleanTxt($(el).find('.result__snippet').first().text()) } }).get() } },
  { name: 'DDG Lite', run: async q => { const $ = cheerio.load(await fetchText(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}&kl=id-id`)); return $('a.result-link').map((_, el) => { const a = $(el); return { title: cleanTxt(a.text()), url: ddgLink(a.attr('href'), 'https://lite.duckduckgo.com'), snip: cleanTxt(a.closest('tr').next('tr').find('td').first().text()) } }).get() } },
  // Wikipedia tetap terjangkau dari jaringan yang memblokir mesin pencari; UA deskriptif wajib agar tidak kena 429
  { name: 'Wikipedia', run: async q => {
      const settled = await Promise.allSettled(['id', 'en'].map(async lang => {
        const { data } = await http.get(`https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=3&prop=extracts%7Cinfo&exintro=1&explaintext=1&inprop=url&format=json`, { headers: { 'User-Agent': 'WA-Selfbot-AI/1.0 (Node.js; bot pencarian pribadi)' }, responseType: 'json', timeout: 15000, validateStatus: st => st === 200 })
        return Object.values(data?.query?.pages || {}).map(pg => ({ title: cleanTxt(pg.title), url: pg.canonicalurl || pg.fullurl || '', snip: cleanTxt(pg.extract).slice(0, 300) }))
      }))
      return settled.filter(x => x.status === 'fulfilled').flatMap(x => x.value).slice(0, 4)
    } },
]
async function searchOnce(q) {
  const settled = await Promise.allSettled(SOURCES.map(s => s.run(q)))
  return settled.filter(x => x.status === 'fulfilled').flatMap(x => x.value).filter(r => r.title && r.url)
}
// fallback browser: Brave halaman penuh hanya bila hasil HTTP kurang (Brave menolak klien HTTP sederhana)
async function searchBrowser(queries, accept) {
  const b = await chromium.launch()
  try {
    const ctx = await b.newContext({ ignoreHTTPSErrors: true, userAgent: UA, locale: 'id-ID' })
    const p = await ctx.newPage()
    p.setDefaultTimeout(20000)
    for (const q of queries.slice(0, 3)) {
      try {
        await p.goto(`https://search.brave.com/search?q=${encodeURIComponent(q)}`, { waitUntil: 'domcontentloaded' })
        await p.waitForTimeout(1800)
        const items = await p.evaluate(() => {
          const seen = new Set(), out = []
          const take = a => {
            const u = a.href, t = (a.innerText || '').trim()
            if (seen.has(u) || t.length < 8 || /brave\.com|google\.com|bing\.com/.test(u)) return
            seen.add(u)
            const box = a.closest('.snippet, .result, li')
            out.push({ title: t.replace(/\s+/g, ' ').slice(0, 140), url: u, snip: (box?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 220) })
          }
          document.querySelectorAll('.snippet a[href^="http"]').forEach(take)
          if (out.length < 6) document.querySelectorAll('a[href^="http"]').forEach(take)
          return out.slice(0, 6)
        }).catch(() => [])
        for (const r of items) accept(r)
      } catch {}
      await new Promise(res => setTimeout(res, 1000))
    }
  } finally { await b.close().catch(() => {}) }
}
export async function search(q) {
  const { queries, terms } = searchPlan(q)
  const seen = new Set(), out = []
  const accept = r => {
    if (out.length >= 14 || !r?.title || !r?.url) return
    if (/bing\.com\/ck\/|duckduckgo\.com\/l\//.test(r.url)) return
    if (terms && !terms.some(tok => new Set(`${r.title} ${r.url} ${r.snip}`.toLowerCase().split(/[^a-z0-9]+/)).has(tok))) return
    const key = dedupeKey(r.url)
    if (seen.has(key)) return
    seen.add(key); out.push(r)
  }
  for (const [i, query] of queries.entries()) {
    if (i) await new Promise(res => setTimeout(res, 700))
    for (const r of await searchOnce(query)) accept(r)
    if (out.length >= 14) break
  }
  const kurang = terms ? out.length < 6 : out.length === 0
  if (kurang) { try { await searchBrowser(queries, accept) } catch {} }
  if (terms) { const num = terms.filter(t => /\d/.test(t)); if (num.length) { const hits = r => { const toks = new Set(`${r.title} ${r.url}`.toLowerCase().split(/[^a-z0-9]+/)); return num.filter(t => toks.has(t)).length }; out.sort((x, y) => hits(y) - hits(x)) } }
  const fmt = list => list.map((r, i) => `${i + 1}. ${r.title}\n${r.url}${r.snip ? `\n${r.snip}` : ''}`).join('\n\n')
  if (out.length) return `Hasil pencarian web untuk "${q}" (${out.length} hasil, multi-sumber):\n\n${fmt(out)}`
  return 'Tidak ada hasil pencarian (semua sumber gagal/terblokir — coba kata kunci lain atau buka URL langsung dengan browse).'
}
// perintah biasa jalan langsung; hanya perintah berbahaya yang perlu konfirmasi
const DANGER = [
  /(?:^|[;&|]\s*)(?:rm|rmdir|del|erase|rd|mv|move|ren|rename|format|mkfs|fdisk|diskpart|shutdown|restart|reboot|poweroff|halt|kill|killall|taskkill|pkill|reg|regedit|sc|netsh|chmod|chown|takeown|icacls|cacls|sudo|su|runas|schtasks|crontab|mount|umount|dd|truncate)(?:\s|$)/i,
  /(?:^|[;&|]\s*)(?:npm|pnpm|yarn)\s+(?:install|i|add|remove|rm|uninstall|publish|link)\b/i,
  /(?:^|[;&|]\s*)pip3?\s+(?:install|uninstall)\b/i,
  /(?:^|[;&|]\s*)(?:apt|apt-get|choco|winget|brew|dnf|yum)\s+(?:install|remove|uninstall|upgrade)\b/i,
  /\bgit\s+(?:push|reset|clean|checkout|switch|rebase|merge)\b/i,
  /(?:^|[;&|]\s*)(?:net\s+user|net\s+localgroup)\b/i,
  /(?:^|\s)(?:rmSync|unlinkSync|rmdirSync|rmtree|remove-item|removeItem)\b/i,
  /\bfind\b[^|;&]*(?:-delete|-exec)\b/i,
  /(?:curl|wget)\b[^|]*\|\s*(?:sh|bash|zsh|node|python3?|pwsh|powershell|cmd)\b/i,
  /\$\(|`/
]
export const isSafe = c => {
  const v = c.trim()
  if (!v || /[\r\n]/.test(v)) return false
  return !DANGER.some(re => re.test(v))
}
export const shell = cmd => new Promise(res => exec(cmd, { timeout: 60000, maxBuffer: 1e6 }, (e, out, err) =>
  res((out + err || e?.message || '(tanpa output)').slice(0, 3500))))
export async function sysinfo() {
  const gb = n => `${(n / 1073741824).toFixed(1)} GB`
  const times = () => os.cpus().reduce((a, c) => [a[0] + c.times.idle, a[1] + Object.values(c.times).reduce((x, y) => x + y)], [0, 0])
  const [i1, t1] = times(); await new Promise(r => setTimeout(r, 1000)); const [i2, t2] = times()
  const d = statfsSync(process.cwd())
  return `OS: ${os.type()} ${os.release()} (${os.arch()})
CPU: ${os.cpus()[0]?.model}, ${os.cpus().length} thread, terpakai ${Math.round(100 - 100 * (i2 - i1) / (t2 - t1 || 1))}%
RAM: terpakai ${gb(os.totalmem() - os.freemem())} dari ${gb(os.totalmem())}
Disk (folder bot): kosong ${gb(d.bavail * d.bsize)} dari ${gb(d.blocks * d.bsize)}
Uptime: ${(os.uptime() / 3600).toFixed(1)} jam`
}
