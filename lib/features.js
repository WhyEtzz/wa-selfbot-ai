import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
export const plugins = new Map()
export async function loadPlugin(file) {
  const p = (await import(new URL(`../plugins/${file}?v=${Date.now()}`, import.meta.url))).default
  plugins.set(p.name, p)
}
export async function loadAll() {
  for (const f of fs.readdirSync('plugins').filter(f => f.endsWith('.js'))) await loadPlugin(f).catch(e => console.error(f, e.message))
}
export function checkCode(code, reserved) {
  const name = code.match(/name:\s*['"]([a-z0-9_]{2,30})['"]/)?.[1]
  if (!name || reserved.includes(name)) throw new Error('Nama fitur tidak valid atau bentrok')
  fs.writeFileSync('data/draft.mjs', code)
  execFileSync(process.execPath, ['--check', 'data/draft.mjs'])
  return name
}
export async function install(name, code) {
  const f = `plugins/${name}.js`
  if (fs.existsSync(f)) fs.copyFileSync(f, `data/${name}.bak`)
  fs.writeFileSync(f, code); await loadPlugin(`${name}.js`)
}
export const remove = name => { if (!plugins.delete(name)) return false; fs.rmSync(`plugins/${name}.js`, { force: true }); return true }
