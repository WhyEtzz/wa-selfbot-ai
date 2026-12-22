// Adapter: baileys dan zapo memakai antarmuka yang sama
// pecah Markdown menjadi bagian teks dan tabel agar tabel bisa dikirim sebagai tabel native
const mdParts = s => {
  const lines = s.split('\n'), out = []
  let text = []
  const flush = () => { const t = text.join('\n').trim(); if (t) out.push({ type: 'text', text: t }); text = [] }
  const isRow = l => /^\s*\|.*\|\s*$/.test(l)
  const cells = l => l.trim().slice(1, -1).split('|').map(c => c.trim())
  for (let i = 0; i < lines.length; i++) {
    if (isRow(lines[i]) && /^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/.test(lines[i + 1] || '')) {
      const head = cells(lines[i]), rows = []
      for (i += 2; i < lines.length && isRow(lines[i]); i++) rows.push(cells(lines[i]))
      i--
      flush()
      out.push({ type: 'table', head, rows })
    } else text.push(lines[i])
  }
  flush()
  return out
}
export async function connect({ lib, onMessage, onState }) {
  const meta = (m, ts) => {
    const senders = m.key.fromMe ? [] : [...new Set([m.key.participant, m.key.participantAlt, m.key.remoteJid, m.key.remoteJidAlt]
      .filter(j => j && !/@(g\.us|broadcast|newsletter)$/.test(j)))]
    return { raw: m, id: m.key.id, chat: m.key.remoteJid, fromMe: m.key.fromMe,
      sender: senders[0] || '', senderAlt: senders[1] || '', senders, message: m.message, ts: Number(ts) || Date.now() / 1000 }
  }
  if (lib === 'zapo') {
    const { WaClient, createStore, ConsoleLogger } = await import('zapo-js')
    const { createSqliteStore } = await import('@zapo-js/store-sqlite')
    const p = Object.fromEntries(['auth','signal','preKey','session','identity','senderKey','appState','privacyToken'].map(k => [k, 'sqlite']))
    const store = createStore({ backends: { sqlite: createSqliteStore({ path: 'data/zapo.sqlite' }) },
      providers: { ...p, messages: 'none', threads: 'none', contacts: 'none' } })
    const c = new WaClient({ store, sessionId: 'default' }, new ConsoleLogger('warn'))
    c.on('auth_qr', ({ qr }) => onState('qr', qr))
    c.on('connection', e => { onState(e.status); if (e.status === 'close' && !e.isLogout) setTimeout(() => c.connect().catch(console.error), 3000) })
    c.on('message', e => onMessage(meta(e, e.timestampSeconds)))
    await c.connect()
    return {
      download: async m => Buffer.from(await c.message.downloadBytes(m.raw)),
      // zapo cukup diberi pesan quoted-nya saja: mediaKey/directPath ada di node media
      downloadQuoted: async (m, q) => {
        if (!q?.message) throw new Error('tidak ada media pada pesan yang direply')
        return Buffer.from(await c.message.downloadBytes(q.message))
      },
      read: async m => {
        const k = m.raw?.key || {}
        await c.message.sendReceipt(k.remoteJid, k.id, { ...(k.participant ? { participant: k.participant } : {}), type: 'read' })
      },
      send: async (jid, x, q) => (await c.message.send(jid,
      x.text ? x.text : { type: x.type, media: x.data, mimetype: x.mimetype, fileName: x.fileName, caption: x.caption },
      q ? { quote: q.raw } : {}))?.id }
  }
  const mod = await import('baileys'); const B = { ...mod.default, ...mod }
  const make = [B.makeWASocket, mod.default?.default, mod.default].find(f => typeof f === 'function')
  const pino = (await import('pino')).default
  let sock
  const start = async () => {
    const { state, saveCreds } = await B.useMultiFileAuthState('data/baileys')
    sock = make({ auth: state, logger: pino({ level: 'silent' }), markOnlineOnConnect: false })
    sock.ev.on('creds.update', saveCreds)
    sock.ev.on('connection.update', ({ connection, qr, lastDisconnect }) => {
      if (qr) onState('qr', qr)
      if (connection) onState(connection)
      if (connection === 'close' && lastDisconnect?.error?.output?.statusCode !== B.DisconnectReason.loggedOut) setTimeout(start, 3000)
    })
    sock.ev.on('messages.upsert', ({ messages }) => messages.forEach(m => m.message && onMessage(meta(m, m.messageTimestamp))))
  }
  await start()
  return {
    download: async m => {
      const buf = await B.downloadMediaMessage(m.raw, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage })
      return Buffer.from(buf)
    },
    // baileys butuh WAMessage utuh; key hasil reply dibangun dari stanzaId/participant quoted
    downloadQuoted: async (m, q) => {
      if (!q?.message) throw new Error('tidak ada media pada pesan yang direply')
      const mine = s => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '')
      const myNum = mine(sock.user?.id)
      const key = { remoteJid: m.chat, id: q.stanzaId || '', ...(q.participant ? { participant: q.participant } : {}),
        fromMe: !!(myNum && mine(q.participant) === myNum) }
      const buf = await B.downloadMediaMessage({ key, message: q.message }, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage })
      return Buffer.from(buf)
    },
    read: async m => { await sock.readMessages([m.raw.key]) },
    resolveAlt: async jid => {
      const lm = sock.signalRepository?.lidMapping
      if (!lm) return null
      if (jid.endsWith('@lid')) return await lm.getPNForLID(jid)
      if (/@(s\.whatsapp\.net|c\.us)$/.test(jid)) return await lm.getLIDForPN(jid)
      return null
    },
    markdown: async (jid, md, q) => (await sock.sendMarkdown(jid, md, q?.raw))?.key?.id,
    table: async (jid, md, q) => (await sock.sendRichMessage(jid, mdParts(md).map(p => p.type === 'table'
      ? { messageType: 4, tableMetadata: { title: '', rows: [{ items: p.head, isHeading: true }, ...p.rows.map(items => ({ items }))] } }
      : { messageType: 2, messageText: p.text }), q?.raw, { useMarkdown: true }))?.key?.id,
    html: async (jid, html, q) => (await sock.sendRichHtml(jid, { id: 'h' + Date.now(), title: 'Selfbot', html }, q?.raw))?.key?.id,
    send: async (jid, x, q) => (await sock.sendMessage(jid,
    x.text ? { text: x.text } : { [x.type]: x.data, ...(x.type === 'video' && { jpegThumbnail: '' }), mimetype: x.mimetype, fileName: x.fileName, caption: x.caption },
    q ? { quoted: q.raw } : {}))?.key.id }
}
export function unwrap(m) {
  while (m) {
    const n = m.deviceSentMessage?.message || m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message
    if (!n) break
    m = n
  }
  return m || {}
}
export const textOf = m => m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || ''
const MEDIA_KEYS = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage']
// pesan yang di-reply beserta kunci reply-nya (stanzaId/participant), sudah di-unwrap dari ephemeral/viewOnce
export function quotedMessageOf(m) {
  const ci = Object.values(m || {}).find(v => v?.contextInfo?.quotedMessage)?.contextInfo
  if (!ci?.quotedMessage) return null
  return { message: unwrap(ci.quotedMessage), stanzaId: ci.stanzaId || '', participant: ci.participant || ci.remoteJid || '' }
}
export const quotedOf = m => {
  const q = quotedMessageOf(m)
  if (!q) return ''
  // quoted media: caption saja, jangan dump JSON (mediaKey/hash itu tak berguna bagi AI)
  if (MEDIA_KEYS.some(k => q.message[k])) return textOf(q.message)
  return textOf(q.message) || JSON.stringify(q.message).slice(0, 4000) // tombol/list bot lain
}
