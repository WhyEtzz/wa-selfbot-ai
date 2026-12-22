import fs from 'node:fs'
import { print } from './logger.js'
fs.mkdirSync('data', { recursive: true })
const F = 'data/store.json', DAY = 864e5
let s = { chats: [], logs: [], days: {} }
try { s = { ...s, ...JSON.parse(fs.readFileSync(F)) } } catch {}
const flush = () => {
  const min = Date.now() - DAY
  s.chats = s.chats.filter(c => c.t > min); s.logs = s.logs.filter(l => l.t > min).slice(0, 500)
  s.days = Object.fromEntries(Object.entries(s.days).slice(-14))
  fs.writeFileSync(F, JSON.stringify(s))
}
export const day = (t = Date.now()) => new Date(t).toLocaleDateString('sv')
export const log = (type, text, detail) => {
  print(type, text, detail)
  s.logs.unshift({ t: Date.now(), type, text: String(text).slice(0, 300) })
  if (type === 'perintah') s.days[day()] = (s.days[day()] || 0) + 1 // hanya angka, tanpa isi pesan
  flush()
}
export const save = (chat, role, text) => { s.chats.push({ t: Date.now(), chat, role, text: text.slice(0, 4000) }); flush() }
export const history = chat => { flush(); return s.chats.filter(c => c.chat === chat).slice(-12).map(c => ({ role: c.role, content: c.text })) }
export const reset = chat => { s.chats = s.chats.filter(c => c.chat !== chat); flush() }
export const snapshot = () => { flush(); return s }
setInterval(flush, 600000); flush()
fs.rmSync('data/chats.json', { force: true })
