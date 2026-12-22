const SIZE = 512;
const MAX_BYTES = 20 * 1024 * 1024;
const WRAP_QUOTES = /^["'](.*)["']$/s;

function clamp(text, max) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}

function sniffMime(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('latin1', 0, 3) === 'GIF') return 'image/gif';
  if (buf[0] === 0x42 && buf[1] === 0x4d) return 'image/bmp';
  if (buf.toString('latin1', 4, 8) === 'ftyp') {
    const brand = buf.toString('latin1', 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1') return 'image/heic';
  }
  return '';
}

function isAnimatedWebp(buf) {
  if (!buf || buf.length < 16) return false;
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return false;
  const head = buf.toString('latin1', 0, Math.min(buf.length, 4096));
  return head.includes('ANIM') || head.includes('ANMF');
}

function fromDataUrl(text) {
  const m = String(text).match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/i);
  if (!m) throw new Error('data URL tidak valid');
  const mimetype = (m[1] || 'image/png').toLowerCase();
  if (m[2]) return { buffer: Buffer.from(String(m[3]).replace(/\s+/g, ''), 'base64'), mimetype, fileName: '' };
  return { buffer: Buffer.from(decodeURIComponent(m[3]), 'latin1'), mimetype, fileName: '' };
}

function fileNameFromUrl(url) {
  try {
    const clean = String(url).split('?')[0].split('#')[0];
    const last = clean.split('/').filter(Boolean).pop() || '';
    return decodeURIComponent(last).slice(0, 80);
  } catch {
    return '';
  }
}

function notePath(note) {
  if (!note) return '';
  const m = String(note).match(/Path:\s*(.+)/);
  return m ? m[1].trim() : '';
}

function noteBase64(note) {
  if (!note) return '';
  const m = String(note).match(/base64,([A-Za-z0-9+/=\s]{64,})/i);
  return m ? m[1].replace(/\s+/g, '') : '';
}

async function readPathBuffer(withPage, rawPath) {
  const target = String(rawPath || '').trim().replace(/^file:\/\//i, '');
  if (!target) throw new Error('path kosong');
  return withPage(async (page) => {
    await page.setContent('<!doctype html><html><body><input id="toimg-input" type="file"></body></html>', { waitUntil: 'domcontentloaded' });
    try {
      await page.setInputFiles('#toimg-input', target);
    } catch (e) {
      throw new Error('path tidak ditemukan atau tidak bisa dibaca: ' + target);
    }
    const out = await page.evaluate(async () => {
      const el = document.getElementById('toimg-input');
      const file = el && el.files && el.files[0];
      if (!file) throw new Error('berkas tidak terbaca');
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = '';
      const step = 0x8000;
      for (let i = 0; i < bytes.length; i += step) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
      }
      return { b64: btoa(bin), type: file.type || '', name: file.name || '', size: bytes.length };
    });
    if (!out || !out.b64) throw new Error('isi berkas kosong: ' + target);
    return {
      buffer: Buffer.from(out.b64, 'base64'),
      mimetype: out.type || '',
      fileName: out.name || '',
    };
  });
}

async function fetchUrlBuffer(http, url) {
  if (!http) throw new Error('http tidak tersedia');
  const res = await http.get(url, {
    responseType: 'arraybuffer',
    timeout: 25000,
    maxContentLength: MAX_BYTES,
    maxBodyLength: MAX_BYTES,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/png,image/*,*/*;q=0.8',
    },
  });
  const headers = (res && res.headers) || {};
  const contentType = String(headers['content-type'] || headers['Content-Type'] || '').split(';')[0].trim().toLowerCase();
  return { buffer: Buffer.from(res.data), mimetype: contentType, fileName: fileNameFromUrl(url) };
}

async function acquireSource(ctx, argSrc) {
  const tries = [];
  const label = [];

  const arg = String(argSrc || '').trim();
  if (arg) {
    if (/^data:image\//i.test(arg)) {
      tries.push({ label: 'data URL argumen', run: async () => fromDataUrl(arg) });
    } else if (/^https?:\/\//i.test(arg)) {
      tries.push({ label: 'URL argumen', run: () => fetchUrlBuffer(ctx.http, arg) });
    } else {
      tries.push({ label: 'path argumen', run: () => readPathBuffer(ctx.withPage, arg) });
    }
  }

  if (ctx.quotedMedia || ctx.quoted) {
    tries.push({
      label: 'media pesan yang di-reply',
      run: async () => {
        const m = await ctx.downloadQuoted();
        if (!m || !m.buffer || !m.buffer.length) throw new Error('media reply tidak punya isi berkas');
        return { buffer: m.buffer, mimetype: m.mimetype || '', fileName: m.fileName || '' };
      },
    });
  }

  const notes = [
    ['media yang dikirim', ctx.media],
    ['media pesan yang di-reply', ctx.quotedMedia],
  ];
  for (const [name, note] of notes) {
    if (!note) continue;
    const b64 = noteBase64(note);
    if (b64) {
      tries.push({
        label: name + ' (base64)',
        run: async () => ({ buffer: Buffer.from(b64, 'base64'), mimetype: '', fileName: '' }),
      });
    }
    const p = notePath(note);
    if (p) {
      tries.push({ label: name + ' (path)', run: () => readPathBuffer(ctx.withPage, p) });
    }
  }

  for (const t of tries) {
    try {
      const got = await t.run();
      if (got && got.buffer && got.buffer.length) return Object.assign({}, got, { source: t.label });
      label.push(t.label + ': berkas kosong');
    } catch (e) {
      label.push(t.label + ': ' + (e && e.message ? e.message : String(e)));
    }
  }

  return { error: label, tried: tries.length };
}

async function convertToPng512(withPage, buffer, mimetype) {
  const mime = mimetype || sniffMime(buffer) || 'image/webp';
  const dataUrl = 'data:' + mime + ';base64,' + buffer.toString('base64');
  return withPage(async (page) => {
    await page.setContent(
      '<!doctype html><html><head><meta charset="utf-8"></head>' +
        '<body style="margin:0;background:transparent">' +
        '<canvas id="toimg-canvas" width="' + SIZE + '" height="' + SIZE + '"></canvas>' +
        '</body></html>',
      { waitUntil: 'domcontentloaded' }
    );
    const res = await page.evaluate(
      async (payload) => {
        const img = new Image();
        img.decoding = 'sync';
        await new Promise((resolve, reject) => {
          img.onload = () => resolve(true);
          img.onerror = () => reject(new Error('gambar tidak dapat dibaca (format tidak didukung)'));
          img.src = payload.src;
        });
        const size = payload.size;
        const sw = img.naturalWidth || img.width || 0;
        const sh = img.naturalHeight || img.height || 0;
        if (!sw || !sh) throw new Error('dimensi gambar sumber tidak terbaca');
        const canvas = document.getElementById('toimg-canvas');
        canvas.width = size;
        canvas.height = size;
        const c = canvas.getContext('2d');
        c.clearRect(0, 0, size, size);
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = 'high';
        const scale = Math.min(size / sw, size / sh);
        const w = Math.max(1, Math.round(sw * scale));
        const h = Math.max(1, Math.round(sh * scale));
        const x = Math.round((size - w) / 2);
        const y = Math.round((size - h) / 2);
        c.drawImage(img, x, y, w, h);
        return { png: canvas.toDataURL('image/png'), srcW: sw, srcH: sh, drawW: w, drawH: h };
      },
      { src: dataUrl, size: SIZE }
    );
    const b64 = String((res && res.png) || '').split(',')[1] || '';
    if (!b64) throw new Error('hasil PNG kosong');
    return {
      buffer: Buffer.from(b64, 'base64'),
      width: SIZE,
      height: SIZE,
      srcWidth: res.srcW,
      srcHeight: res.srcH,
      contentWidth: res.drawW,
      contentHeight: res.drawH,
      mime: 'image/png',
    };
  });
}

export default {
  name: 'toimg',
  desc: 'Ubah sticker WebP atau gambar apa pun menjadi PNG 512x512 (latar transparan) lalu kirim ke chat',
  usage: 'path file gambar/sticker atau URL gambar (opsional; bila kosong memakai media yang dikirim/di-reply). Contoh: toimg data/media/sticker-1.webp | toimg https://contoh.com/a.webp | reply stiker lalu ketik toimg',
  async run(ctx) {
    const reply = typeof ctx.reply === 'function' ? ctx.reply : async () => {};
    try {
      let argSrc = typeof ctx.args === 'string' ? ctx.args.trim() : '';
      if (argSrc) {
        const m = argSrc.match(WRAP_QUOTES);
        if (m) argSrc = m[1].trim();
      }

      if (typeof ctx.withPage !== 'function') {
        await reply('Fitur toimg butuh modul gambar (withPage/playwright) yang tidak tersedia di bot ini.');
        return;
      }
      if (typeof ctx.sendFile !== 'function') {
        await reply('Fitur toimg butuh mekanisme pengiriman berkas (sendFile) yang tidak tersedia di bot ini.');
        return;
      }

      const got = await acquireSource(ctx, argSrc);

      if (got.error) {
        const detail = got.error.slice(0, 4).join('\n');
        if (!got.tried) {
          await reply(
            'Tidak ada sumber gambar.\n' +
              'Kirim gambar/sticker, reply gambarnya, atau sebut path/URL-nya.\n' +
              'Contoh: toimg data/media/sticker-1.webp'
          );
        } else {
          await reply('Gagal mengambil berkas gambar.\n' + clamp(detail, 500));
        }
        return;
      }

      const buffer = got.buffer;
      if (buffer.length > MAX_BYTES) {
        await reply('Berkas terlalu besar (' + (buffer.length / 1048576).toFixed(1) + ' MB). Maksimal 20 MB.');
        return;
      }

      const mime = (got.mimetype && /^image\//i.test(got.mimetype) ? got.mimetype : sniffMime(buffer) || 'image/webp').toLowerCase();
      if (!/^image\//i.test(mime)) {
        await reply('Berkas sumber bukan gambar yang dikenali (terdeteksi: ' + (mime || 'tidak diketahui') + ').');
        return;
      }

      const animated = isAnimatedWebp(buffer);

      let png = null;
      let converted = true;
      let convertError = '';
      try {
        png = await convertToPng512(ctx.withPage, buffer, mime);
      } catch (e) {
        convertError = e && e.message ? e.message : String(e);
        if (mime === 'image/png') {
          png = {
            buffer,
            width: 0,
            height: 0,
            srcWidth: 0,
            srcHeight: 0,
            contentWidth: 0,
            contentHeight: 0,
            mime: 'image/png',
          };
          converted = false;
        } else {
          await reply('Gagal mengubah gambar ke PNG: ' + clamp(convertError, 300));
          return;
        }
      }

      const fileName = 'toimg-' + Date.now() + '.png';
      const kb = (png.buffer.length / 1024).toFixed(1);

      await ctx.sendFile('image', png.buffer, 'image/png', fileName, '');

      const lines = ['Gambar PNG siap.'];
      if (converted) {
        lines.push('Dimensi: ' + png.width + 'x' + png.height + ' (isi ' + png.contentWidth + 'x' + png.contentHeight + ', latar transparan)');
        lines.push('Sumber: ' + png.srcWidth + 'x' + png.srcHeight + ' · ' + mime);
      } else {
        lines.push('Dimensi: tidak diubah ke 512x512 (konversi gagal: ' + clamp(convertError, 160) + ')');
        lines.push('Berkas sumber sudah PNG, dikirim apa adanya. Sumber: ' + mime);
      }
      lines.push('Ukuran: ' + kb + ' KB');
      lines.push('File: ' + fileName);
      if (animated) lines.push('Catatan: sumber WebP animasi, hanya frame pertama yang dipakai.');

      await reply(lines.join('\n'));

      if (typeof ctx.log === 'function') {
        ctx.log('toimg: ' + got.source + ' -> ' + fileName + ' (' + png.buffer.length + ' byte, converted=' + converted + ')');
      }
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      await reply('Terjadi kesalahan saat mengubah gambar: ' + clamp(msg, 300));
    }
  },
};