const color = { perintah: 36, ai: 35, langkah: 33, hasil: 32, kirim: 34, unduh: 96, koneksi: 92, konfirmasi: 93, galat: 31 }
const paint = (n, s) => process.stdout.isTTY ? `\x1b[${n}m${s}\x1b[0m` : s
const clip = v => String(v).replace(/[\x00-\x1f\x7f]+/g, ' ').slice(0, process.env.LOG_LEVEL === 'debug' ? 2000 : 140)
export function print(type, title, detail = {}) {
  const time = new Date().toLocaleTimeString('id-ID', { hour12: false })
  console.log(`${paint(90, time)}  ${paint(color[type] || 37, type.toUpperCase().padEnd(11))} ${clip(title)}`)
  const rows = Object.entries(detail).filter(([, v]) => v !== undefined && v !== '')
  rows.forEach(([k, v], i) => console.log(`${' '.repeat(22)}${paint(90, i === rows.length - 1 ? '└─' : '├─')} ${k.padEnd(8)} ${clip(v)}`))
}
export function banner(info) {
  const line = '─'.repeat(52)
  console.log(paint(35, `\n╭${line}╮\n│${'SELFBOT AI'.padStart(31).padEnd(52)}│\n╰${line}╯`))
  for (const [k, v] of Object.entries(info)) console.log(`  ${k.padEnd(10)} ${v}`)
  console.log('')
}
