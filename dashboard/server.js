import http from 'node:http'
import fs from 'node:fs'
import QR from 'qrcode'
export function dashboard(data, actions) {
  const port = Number(process.env.DASH_PORT || 3030)
  http.createServer(async (req, res) => {
    const json = (o, code = 200) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o))
    try {
      if (!/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host)) return json({}, 403)
      if (req.url === '/api') { const d = data(); return json({ ...d, qr: d.qr && await QR.toDataURL(d.qr) }) }
      if (req.method === 'POST' && req.url === '/act') {
        // header khusus + cek origin mencegah situs lain memicu aksi (CSRF)
        if (req.headers['x-dash'] !== '1' || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) return json({}, 403)
        let body = ''
        for await (const chunk of req) { body += chunk; if (body.length > 5000) return json({}, 413) }
        const { action, id, value } = JSON.parse(body)
        if (!Object.hasOwn(actions, action)) return json({ message: 'Aksi tidak dikenal' }, 400)
        return json({ message: await actions[action](id, value) })
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(new URL('index.html', import.meta.url)))
    } catch (e) { json({ message: e.message }, 500) }
  }).listen(port, '127.0.0.1', () => console.log(`Dashboard: http://localhost:${port}`))
}
