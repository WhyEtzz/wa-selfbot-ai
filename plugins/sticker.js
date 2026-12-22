export default {
  name: 'sticker',
  desc: 'Buat sticker WhatsApp dan baca/tulis metadata EXIF sticker WebP (pack name, publisher, pack id, emojis) murni Node.js tanpa encode ulang',
  usage: 'path gambar (atau media yang dikirim/di-reply) | create ["path"] | rename ["path file.webp" |] <pack> [| <publisher>] [| <emoji ...>] | rename <pack> [| <publisher>] | rename publisher <teks> | rename set default <pack> [| <publisher>] [| <emoji ...>] | reset | info [path file.webp]',
  async run(ctx) {
    const { args, media, quotedMedia, sendFile, reply, downloadQuoted } = ctx || {};
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { execFileSync } = await import('node:child_process');

    const DEFAULT_PACK_ID = 'com.picmax.wemoji.stickercontentprovider WSP20200605193559876';
    const DEFAULT_PACK_NAME = 'punya ichi';
    const DEFAULT_PUBLISHER = 'Tenor';
    const DEFAULT_EMOJIS = ['😗', '👉', '🫂'];
    const MAX_EMOJIS = 12;
    const TAG_PACK = 0x5741; // 22337
    const CONFIG_DIR = 'data';
    const CONFIG_PATH = path.join(CONFIG_DIR, 'sticker-config.json');
    const MEDIA_DIR = path.join('data', 'media');
    const WRAP_QUOTES = /^["'](.*)["']$/s;

    const PY_SCRIPT = String.raw`from PIL import Image
import sys,struct,json
src,out=sys.argv[1],sys.argv[2]
raw=sys.argv[3] if len(sys.argv)>3 else ''
meta=None
if isinstance(raw,str) and raw.strip():
    try:
        cand=json.loads(raw)
        if isinstance(cand,dict):
            meta=cand
    except Exception:
        meta=None
im=Image.open(src)
im.seek(0)
im=im.convert('RGBA')
im.thumbnail((512,512), Image.LANCZOS)
canvas=Image.new('RGBA',(512,512),(0,0,0,0))
canvas.paste(im, ((512-im.width)//2,(512-im.height)//2), im)
emojis_out=[]
if meta is None:
    canvas.save(out,format='WEBP',quality=92)
else:
    name=meta.get('packName')
    publisher=meta.get('publisher')
    pack_id=meta.get('packId')
    emojis=meta.get('emojis')
    data={}
    data['sticker-pack-name']=name if isinstance(name,str) else ''
    if isinstance(publisher,str) and publisher.strip():
        data['sticker-pack-publisher']=publisher
    data['sticker-pack-id']=pack_id if isinstance(pack_id,str) and pack_id.strip() else 'com.picmax.wemoji.stickercontentprovider WSP20200605193559876'
    if isinstance(emojis,list):
        emojis_out=[e.strip() for e in emojis if isinstance(e,str) and e.strip()]
    if emojis_out:
        data['emojis']=emojis_out
    js=json.dumps(data,separators=(',',':'),ensure_ascii=False).encode('utf-8')
    tag=22337
    off=8+2+12+4
    tiff=struct.pack('<2sHI',b'II',42,8)+struct.pack('<H',1)+struct.pack('<HHI',tag,1,len(js))+struct.pack('<I',off)+struct.pack('<I',0)+js
    exif=b'Exif\x00\x00'+tiff
    canvas.save(out,format='WEBP',quality=92,exif=exif)
print(json.dumps({'w':canvas.width,'h':canvas.height,'emojis':emojis_out}))
`;

    /* ---------- util teks ---------- */

    function stripQuotes(text) {
      const s = String(text == null ? '' : text).trim();
      const m = s.match(WRAP_QUOTES);
      return m ? m[1].trim() : s;
    }

    function clamp(text, max) {
      const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
      return s.length > max ? s.slice(0, max) : s;
    }

    function emojiText(list) {
      return Array.isArray(list) && list.length ? list.join(' ') : '(kosong)';
    }

    function errText(e) {
      if (!e) return 'kesalahan tidak diketahui';
      const raw = e.stderr || (e.output && e.output[2]) || e.message || e;
      return Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
    }

    /* ---------- konfigurasi ---------- */

    function defaultConfig() {
      return {
        packName: DEFAULT_PACK_NAME,
        publisher: DEFAULT_PUBLISHER,
        packId: DEFAULT_PACK_ID,
        emojis: DEFAULT_EMOJIS.slice(),
      };
    }

    function readEmojis(value) {
      if (!Array.isArray(value)) return [];
      const out = [];
      for (const item of value) {
        if (typeof item !== 'string') continue;
        const s = item.trim();
        if (!s || out.includes(s)) continue;
        out.push(s);
        if (out.length >= MAX_EMOJIS) break;
      }
      return out;
    }

    function normaliseEmojis(value) {
      const out = readEmojis(value);
      return out.length ? out : DEFAULT_EMOJIS.slice();
    }

    function normaliseConfig(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      const packName = typeof data.packName === 'string' ? data.packName.trim() : '';
      const publisher = typeof data.publisher === 'string' ? data.publisher.trim() : '';
      const packId = typeof data.packId === 'string' && data.packId.trim() ? data.packId.trim() : DEFAULT_PACK_ID;
      return { packName, publisher, packId, emojis: normaliseEmojis(data.emojis) };
    }

    function saveConfig(cfg) {
      const safe = normaliseConfig(cfg) || defaultConfig();
      try {
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(safe, null, 2) + '\n', 'utf8');
      } catch {
        // penyimpanan gagal, tetap kembalikan nilai
      }
      return safe;
    }

    function loadConfig() {
      try {
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
      } catch {
        // diabaikan
      }
      let raw = null;
      try {
        raw = fs.readFileSync(CONFIG_PATH, 'utf8');
      } catch {
        raw = null;
      }
      if (raw === null) return saveConfig(defaultConfig());
      let parsed = null;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
      const cfg = normaliseConfig(parsed);
      if (!cfg) return saveConfig(defaultConfig());
      return cfg;
    }

    function parseEmojiList(text) {
      const raw = typeof text === 'string' ? text.trim() : '';
      if (!raw) return [];
      if (['-', 'clear', 'hapus', 'kosong', 'reset', 'none'].includes(raw.toLowerCase())) return [];
      return readEmojis(raw.split(/[\s,]+/));
    }

    /* ---------- sumber berkas ---------- */

    function notePath(note) {
      if (!note) return '';
      let text = '';
      if (typeof note === 'string') text = note;
      else if (typeof note === 'object') {
        const cand = note.notes || note.note || note.path || note.caption || '';
        text = typeof cand === 'string' ? cand : String(cand);
      } else text = String(note);
      const m = text.match(/Path:\s*(.+)/);
      return m ? m[1].trim() : '';
    }

    function looksLikePath(text) {
      const s = stripQuotes(text);
      if (!s) return false;
      if (/\.(webp|png|jpe?g|gif|bmp)$/i.test(s)) return true;
      if (s.includes('/') || s.includes('\\')) return true;
      try {
        return fs.existsSync(s);
      } catch {
        return false;
      }
    }

    async function resolveSourcePath(explicitPath) {
      const direct = stripQuotes(explicitPath || '');
      if (direct) return direct;
      const fromNotes = notePath(media) || notePath(quotedMedia);
      if (fromNotes) return fromNotes;
      if (typeof downloadQuoted === 'function') {
        try {
          const got = await downloadQuoted();
          if (got && got.path) return String(got.path);
          if (got && got.note) {
            const m = String(got.note).match(/Path:\s*(.+)/);
            if (m) return m[1].trim();
          }
        } catch {
          // tidak ada media pada pesan yang di-reply
        }
      }
      return '';
    }

    function readFileBuffer(src) {
      if (!src) return { error: 'Path berkas belum diberikan.' };
      let stat;
      try {
        if (!fs.existsSync(src)) return { error: 'Path tidak ditemukan: ' + clamp(src, 200) };
        stat = fs.statSync(src);
      } catch (e) {
        return { error: 'Gagal membaca path: ' + clamp(errText(e), 300) };
      }
      if (!stat.isFile()) return { error: 'Path bukan berkas: ' + clamp(src, 200) };
      try {
        return { buf: fs.readFileSync(src), src };
      } catch (e) {
        return { error: 'Gagal membaca berkas: ' + clamp(errText(e), 300) };
      }
    }

    function isWebp(buf) {
      return Buffer.isBuffer(buf) && buf.length >= 12
        && buf.toString('latin1', 0, 4) === 'RIFF'
        && buf.toString('latin1', 8, 12) === 'WEBP';
    }

    function readStickerBuffer(src) {
      const read = readFileBuffer(src);
      if (read.error) return read;
      if (!isWebp(read.buf)) return { error: 'Berkas bukan WebP yang valid: ' + clamp(src, 200) };
      return read;
    }

    /* ---------- RIFF / WebP chunk ---------- */

    function walkChunks(buf) {
      const chunks = [];
      if (buf.length < 12) return chunks;
      let off = 12;
      while (off + 8 <= buf.length) {
        const id = buf.toString('latin1', off, off + 4);
        const size = buf.readUInt32LE(off + 4);
        const start = off + 8;
        const end = start + size;
        if (end > buf.length) break;
        chunks.push({ id, size, start, end });
        off = end + (size % 2);
        if (off <= start) break;
      }
      return chunks;
    }

    function makeChunk(id, data) {
      const src = Buffer.isBuffer(data) ? data : Buffer.from(data);
      const pad = src.length % 2;
      const out = Buffer.alloc(8 + src.length + pad);
      out.write(String(id).slice(0, 4).padEnd(4, ' '), 0, 4, 'latin1');
      out.writeUInt32LE(src.length, 4);
      src.copy(out, 8);
      return out;
    }

    function buildExifPayload(meta) {
      const data = {};
      data['sticker-pack-name'] = typeof meta.packName === 'string' ? meta.packName : '';
      if (typeof meta.publisher === 'string' && meta.publisher.trim()) {
        data['sticker-pack-publisher'] = meta.publisher;
      }
      data['sticker-pack-id'] = typeof meta.packId === 'string' && meta.packId.trim() ? meta.packId.trim() : DEFAULT_PACK_ID;
      data.emojis = readEmojis(meta.emojis);

      const js = Buffer.from(JSON.stringify(data), 'utf8');

      const header = Buffer.alloc(8);
      header.write('II', 0, 2, 'latin1');
      header.writeUInt16LE(42, 2);
      header.writeUInt32LE(8, 4);

      const ifdCount = Buffer.alloc(2);
      ifdCount.writeUInt16LE(1, 0);

      const valueOffset = 8 + 2 + 12 + 4; // 26, relatif ke awal TIFF
      const entry = Buffer.alloc(12);
      entry.writeUInt16LE(TAG_PACK, 0);
      entry.writeUInt16LE(1, 2);
      entry.writeUInt32LE(js.length, 4);
      entry.writeUInt32LE(valueOffset, 8);

      const nextIfd = Buffer.alloc(4);
      nextIfd.writeUInt32LE(0, 0);

      const tiff = Buffer.concat([header, ifdCount, entry, nextIfd, js]);
      return Buffer.concat([Buffer.from('Exif\u0000\u0000', 'latin1'), tiff]);
    }

    function replaceExifChunk(buf, exifPayload) {
      const chunks = walkChunks(buf);
      const exifChunk = makeChunk('EXIF', exifPayload);

      const head = Buffer.alloc(12);
      head.write('RIFF', 0, 4, 'latin1');
      head.write('WEBP', 8, 4, 'latin1');

      const parts = [head];
      let inserted = false;

      for (const c of chunks) {
        if (c.id === 'EXIF') {
          if (!inserted) {
            parts.push(exifChunk);
            inserted = true;
          }
          continue;
        }
        const data = Buffer.from(buf.subarray(c.start, c.end));
        if (c.id === 'VP8X' && data.length >= 1) {
          data[0] = data[0] | 0x08; // flag EXIF pada VP8X, bitstream gambar tidak disentuh
          parts.push(makeChunk('VP8X', data));
          if (!inserted) {
            parts.push(exifChunk);
            inserted = true;
          }
          continue;
        }
        parts.push(makeChunk(c.id, data));
      }

      if (!inserted) parts.push(exifChunk);

      const out = Buffer.concat(parts);
      out.writeUInt32LE(out.length - 8, 4); // perbaiki ukuran RIFF
      return out;
    }

    function parseStickerMetadata(buf) {
      const result = {
        ok: false,
        reason: '',
        hasExif: false,
        packName: '',
        publisher: '',
        packId: '',
        emojis: [],
        animated: false,
        raw: null,
      };
      if (!Buffer.isBuffer(buf) || buf.length < 12) { result.reason = 'berkas terlalu kecil'; return result; }
      if (buf.toString('latin1', 0, 4) !== 'RIFF') { result.reason = 'header RIFF tidak valid'; return result; }
      if (buf.toString('latin1', 8, 12) !== 'WEBP') { result.reason = 'header WEBP tidak valid'; return result; }

      const chunks = walkChunks(buf);
      result.animated = chunks.some((c) => c.id === 'ANIM' || c.id === 'ANMF');

      const exifChunk = chunks.find((c) => c.id === 'EXIF');
      if (!exifChunk) { result.reason = 'chunk EXIF tidak ditemukan'; return result; }
      result.hasExif = true;

      const exif = buf.subarray(exifChunk.start, exifChunk.end);
      let t = 0;
      if (exif.length > 6 && exif.toString('latin1', 0, 6) === 'Exif\u0000\u0000') t = 6;
      if (t + 8 > exif.length) { result.reason = 'payload EXIF terlalu pendek'; return result; }

      const order = exif.toString('latin1', t, t + 2);
      const le = order === 'II';
      if (!le && order !== 'MM') { result.reason = 'header TIFF tidak dikenal'; return result; }

      const rd16 = (o) => (le ? exif.readUInt16LE(o) : exif.readUInt16BE(o));
      const rd32 = (o) => (le ? exif.readUInt32LE(o) : exif.readUInt32BE(o));

      if (rd16(t + 2) !== 42) { result.reason = 'magic TIFF bukan 42'; return result; }
      const ifdStart = t + rd32(t + 4);
      if (ifdStart + 2 > exif.length) { result.reason = 'offset IFD di luar payload'; return result; }

      const entries = rd16(ifdStart);
      let found = null;
      for (let i = 0; i < entries; i += 1) {
        const e = ifdStart + 2 + i * 12;
        if (e + 12 > exif.length) break;
        if (rd16(e) !== TAG_PACK) continue;
        const num = rd32(e + 4);
        const start = t + rd32(e + 8);
        if (start + num > exif.length) { result.reason = 'nilai tag 22337 terpotong'; return result; }
        found = exif.subarray(start, start + num).toString('utf8');
        break;
      }

      if (found === null) { result.reason = 'tag 22337 tidak ditemukan'; return result; }

      let meta;
      try {
        meta = JSON.parse(found);
      } catch {
        result.reason = 'JSON pada tag 22337 tidak valid';
        return result;
      }

      result.ok = true;
      result.raw = meta;
      result.packName = typeof meta['sticker-pack-name'] === 'string' ? meta['sticker-pack-name'] : '';
      result.publisher = typeof meta['sticker-pack-publisher'] === 'string' ? meta['sticker-pack-publisher'] : '';
      result.packId = typeof meta['sticker-pack-id'] === 'string' ? meta['sticker-pack-id'] : '';
      result.emojis = readEmojis(meta.emojis);
      return result;
    }

    function splitRenameBody(bodyText) {
      const out = { path: '', packName: null, publisher: null, emojis: null };
      let body = String(bodyText || '').trim();

      const headMatch = body.match(/^(["'][\s\S]*?["'])\s*\|?\s*([\s\S]*)$/);
      if (headMatch) {
        const cand = stripQuotes(headMatch[1]);
        if (cand && looksLikePath(cand)) {
          out.path = cand;
          body = headMatch[2].trim();
        }
      }

      let segs = body ? body.split('|').map((s) => s.trim()) : [];

      if (!out.path && segs.length && looksLikePath(segs[0])) {
        out.path = stripQuotes(segs[0]);
        segs = segs.slice(1);
      }

      if (!out.path && body && !body.includes('|') && looksLikePath(body)) {
        out.path = stripQuotes(body);
        segs = [];
      }

      if (segs.length > 0 && segs[0]) out.packName = clamp(segs[0], 128);
      if (segs.length > 1 && segs[1]) out.publisher = clamp(segs[1], 128);
      if (segs.length > 2) out.emojis = parseEmojiList(segs.slice(2).join(' '));
      return out;
    }

    /* ---------- rename (murni Node.js) ---------- */

    function saveAndSend(outBuf, fileNameBase, caption) {
      try {
        fs.mkdirSync(MEDIA_DIR, { recursive: true });
      } catch {
        // diabaikan
      }
      const outPath = path.join(MEDIA_DIR, fileNameBase + '-' + Date.now() + '.webp');
      fs.writeFileSync(outPath, outBuf);
      return outPath;
    }

    async function doRename(given) {
      const cfg = loadConfig();
      const src = await resolveSourcePath(given && given.path ? given.path : '');
      if (!src) {
        await reply(
          'Sebutkan path stiker WebP atau kirim/reply stiker.\n' +
          'Format: sticker rename "path file.webp" | <pack name> [| <publisher>] [| <emoji ...>]\n' +
          'Atau: sticker rename <pack name> [| <publisher>]\n' +
          'Hanya publisher: sticker rename publisher <teks>'
        );
        return;
      }

      const read = readStickerBuffer(src);
      if (read.error) {
        await reply(read.error);
        return;
      }

      const current = parseStickerMetadata(read.buf);

      const packName = given && given.packName !== null
        ? given.packName
        : (current.ok && current.packName ? current.packName : cfg.packName);
      const publisher = given && given.publisher !== null
        ? given.publisher
        : (current.ok && current.publisher ? current.publisher : cfg.publisher);
      const packId = (current.ok && current.packId) || cfg.packId || DEFAULT_PACK_ID;
      const emojis = given && given.emojis !== null
        ? given.emojis
        : (current.ok && current.emojis.length ? current.emojis : normaliseEmojis(cfg.emojis));

      if (!packName) {
        await reply('Nama paket tidak boleh kosong. Format: sticker rename <pack name> [| <publisher>]');
        return;
      }

      let outBuf;
      try {
        outBuf = replaceExifChunk(read.buf, buildExifPayload({ packName, publisher, packId, emojis }));
      } catch (e) {
        await reply('Gagal menulis ulang chunk EXIF: ' + clamp(errText(e), 300));
        return;
      }

      let outPath = '';
      try {
        outPath = saveAndSend(outBuf, 'sticker-renamed', packName);
      } catch (e) {
        await reply('Gagal menyimpan berkas hasil: ' + clamp(errText(e), 300));
        return;
      }

      const check = parseStickerMetadata(outBuf);
      const fileName = path.basename(outPath);
      const caption = 'Sticker: ' + packName + (publisher ? ' | ' + publisher : '') + ' | ' + emojiText(emojis);

      let sent = false;
      try {
        await sendFile('sticker', outBuf, 'image/webp', fileName, caption);
        sent = true;
      } catch {
        try {
          await sendFile('document', outBuf, 'image/webp', fileName, caption);
          sent = true;
        } catch {
          // berkas tetap tersimpan di disk, lanjut balas ringkasan
        }
      }
      if (sent) { try { fs.rmSync(outPath, { force: true }); } catch {} }

      const lines = [
        'Metadata sticker diperbarui (tanpa encode ulang).',
        'Pack name: ' + (packName || '(kosong)'),
        'Publisher: ' + (publisher || '(kosong)'),
        'Pack id: ' + packId,
        'Emojis: ' + emojiText(emojis) + (emojis.length ? ' (' + emojis.length + ')' : ''),
        'Ukuran: ' + (outBuf.length / 1024).toFixed(1) + ' KB',
      ];
      if (current.animated) lines.push('Catatan: WebP animasi, semua frame tetap utuh.');
      if (!check.ok) lines.push('Peringatan: metadata hasil tidak terbaca (' + check.reason + ').');
      lines.push('File terkirim: ' + fileName);
      await reply(lines.join('\n'));
    }

    /* ---------- create ---------- */

    function pyErrorMissing(err) {
      const text = errText(err);
      if (err && (err.code === 'ENOENT' || /ENOENT/.test(text))) return 'interpreter tidak ditemukan';
      if (/ModuleNotFoundError|No module named|PIL/i.test(text)) return 'modul Pillow (PIL) tidak tersedia';
      return '';
    }

    function needsPythonMessage(reason) {
      return [
        'Konversi gambar ke WebP butuh Python + Pillow, dan itu tidak tersedia di perangkat ini.',
        'Penyebab: ' + reason + '.',
        'Alternatif: ubah dulu gambarnya ke .webp, lalu jalankan:',
        'sticker rename "path file.webp" | <pack name> [| <publisher>] [| <emoji ...>]',
      ].join('\n');
    }

    function runPython(exe, script, src, out, metaJson) {
      return execFileSync(exe, [script, src, out, metaJson], {
        encoding: 'utf8',
        timeout: 60000,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    }

    async function sendStickerResult(buf, outPath, extraLines) {
      const meta = parseStickerMetadata(buf);
      const fileName = path.basename(outPath);
      let sent = false;
      try {
        await sendFile('sticker', buf, 'image/webp', fileName, meta.ok ? meta.packName : '');
        sent = true;
      } catch {
        try {
          await sendFile('document', buf, 'image/webp', fileName, meta.ok ? meta.packName : '');
          sent = true;
        } catch {
          // tetap balas ringkasan
        }
      }
      if (sent) { try { fs.rmSync(outPath, { force: true }); } catch {} }
      const lines = ['Sticker siap.', 'Ukuran: ' + (buf.length / 1024).toFixed(1) + ' KB'];
      if (meta.ok) {
        lines.push('Pack name: ' + (meta.packName || '(kosong)'));
        lines.push('Publisher: ' + (meta.publisher || '(kosong)'));
        lines.push('Pack id: ' + (meta.packId || '(kosong)'));
        lines.push('Emojis: ' + emojiText(meta.emojis));
      } else if (!meta.hasExif) {
        lines.push('Metadata: tidak ada (default kosong)');
      } else {
        lines.push('Metadata: tidak terbaca (' + meta.reason + ')');
      }
      if (Array.isArray(extraLines)) lines.push(...extraLines);
      lines.push('File terkirim: ' + fileName);
      await reply(lines.join('\n'));
    }

    async function doCreate(explicitPath) {
      const src = await resolveSourcePath(explicitPath);
      if (!src) {
        await reply(
          'Kirim gambar, reply gambar, atau sebut path gambarnya.\n' +
          'sticker [create] ["path"] untuk membuat sticker, sticker rename ... untuk mengganti metadata.'
        );
        return;
      }

      const read = readFileBuffer(src);
      if (read.error) {
        await reply(read.error);
        return;
      }

      const cfg = loadConfig();

      // Sumber sudah WebP: cukup tempel chunk EXIF, tanpa resize dan tanpa Python.
      if (isWebp(read.buf)) {
        let outBuf;
        try {
          outBuf = replaceExifChunk(read.buf, buildExifPayload(cfg));
        } catch (e) {
          await reply('Gagal menulis chunk EXIF: ' + clamp(errText(e), 300));
          return;
        }
        let outPath = '';
        try {
          outPath = saveAndSend(outBuf, 'sticker', cfg.packName);
        } catch (e) {
          await reply('Gagal menyimpan sticker: ' + clamp(errText(e), 300));
          return;
        }
        await sendStickerResult(outBuf, outPath, [
          'Dimensi: tidak diubah (sumber sudah WebP)',
          'Encode ulang: tidak (bitstream dipertahankan)',
        ]);
        return;
      }

      // Bukan WebP: butuh Python + Pillow untuk konversi/resize.
      try {
        fs.mkdirSync(MEDIA_DIR, { recursive: true });
      } catch {
        // diabaikan
      }
      const scriptPath = path.join('data', 'sticker_maker.py');
      try {
        fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
        fs.writeFileSync(scriptPath, PY_SCRIPT, 'utf8');
      } catch {
        // bila gagal menulis skrip, jalur python akan gagal dan ditangani di bawah
      }

      const metaJson = JSON.stringify({
        packName: cfg.packName,
        publisher: cfg.publisher,
        packId: cfg.packId || DEFAULT_PACK_ID,
        emojis: cfg.emojis,
      });
      const outPath = path.join(MEDIA_DIR, 'sticker-' + Date.now() + '.webp');

      let pyOut = '';
      let lastReason = '';
      let hardError = '';
      for (const exe of ['python', 'python3', 'py']) {
        try {
          pyOut = runPython(exe, scriptPath, src, outPath, metaJson);
          hardError = '';
          lastReason = '';
          break;
        } catch (e) {
          const missing = pyErrorMissing(e);
          if (missing) {
            lastReason = missing;
            continue;
          }
          hardError = errText(e) || 'kesalahan tidak diketahui';
          break;
        }
      }

      if (hardError) {
        await reply('Gagal membuat sticker: ' + clamp(hardError, 400));
        return;
      }

      if (lastReason) {
        await reply(needsPythonMessage(lastReason));
        return;
      }

      let outBuf = null;
      try {
        outBuf = fs.readFileSync(outPath);
      } catch {
        outBuf = null;
      }
      if (!outBuf) {
        await reply('Python selesai tetapi berkas sticker tidak terbentuk.');
        return;
      }

      const pyInfo = (() => {
        try {
          return JSON.parse(String(pyOut).trim().split('\n').pop());
        } catch {
          return null;
        }
      })();
      const dims = pyInfo && pyInfo.w && pyInfo.h ? pyInfo.w + 'x' + pyInfo.h : '512x512';
      await sendStickerResult(outBuf, outPath, ['Dimensi: ' + dims]);
    }

    /* ---------- ringkasan info ---------- */

    function configSummary(cfg) {
      return [
        'Setelan sticker aktif:',
        'Pack name: ' + (cfg.packName || '(kosong)'),
        'Publisher: ' + (cfg.publisher || '(kosong)'),
        'Pack id: ' + (cfg.packId || DEFAULT_PACK_ID),
        'Emojis: ' + emojiText(cfg.emojis) + (cfg.emojis.length ? ' (' + cfg.emojis.length + ')' : ''),
        'Berkas: ' + CONFIG_PATH,
      ].join('\n');
    }

    function fileMetaSummary(src, buf) {
      const meta = parseStickerMetadata(buf);
      const lines = ['Metadata sticker pada berkas:', 'File: ' + clamp(src, 220)];
      if (!meta.ok) {
        lines.push('Status: tidak terbaca' + (meta.reason ? ' (' + meta.reason + ')' : ''));
        lines.push('Chunk EXIF: ' + (meta.hasExif ? 'ada' : 'tidak ada'));
      } else {
        lines.push('Pack name: ' + (meta.packName || '(kosong)'));
        lines.push('Publisher: ' + (meta.publisher || '(kosong)'));
        lines.push('Pack id: ' + (meta.packId || '(kosong)'));
        lines.push('Emojis: ' + emojiText(meta.emojis) + (meta.emojis.length ? ' (' + meta.emojis.length + ')' : ''));
        lines.push('Animasi: ' + (meta.animated ? 'ya' : 'tidak'));
      }
      lines.push('Ukuran: ' + (buf.length / 1024).toFixed(1) + ' KB');
      return lines.join('\n');
    }

    /* ---------- router perintah ---------- */

    try {
      const rawArgs = typeof args === 'string' ? args.trim() : '';
      let head = '';
      let rest = '';
      if (rawArgs) {
        const m = rawArgs.match(/^(\S+)\s*([\s\S]*)$/);
        if (m) {
          head = m[1].toLowerCase();
          rest = m[2].trim();
        }
      }

      if (head === 'set') {
        const cfg = loadConfig();
        if (!rest) {
          await reply(
            'Format:\n' +
            'sticker set <nama paket> [| <publisher>] [| <emoji1 emoji2 ...>]\n' +
            'sticker set emojis <emoji dipisah spasi> (pakai - untuk mengosongkan)'
          );
          return;
        }

        const emojiCmd = rest.match(/^(emojis?|emoji)\b\s*([\s\S]*)$/i);
        if (emojiCmd) {
          const saved = saveConfig({
            packName: cfg.packName,
            publisher: cfg.publisher,
            packId: cfg.packId || DEFAULT_PACK_ID,
            emojis: parseEmojiList(emojiCmd[2]),
          });
          await reply(
            'Emojis sticker disimpan: ' + emojiText(saved.emojis) + '\n' +
            'Pack name: ' + (saved.packName || '(kosong)') + '\n' +
            'Publisher: ' + (saved.publisher || '(kosong)')
          );
          return;
        }

        const parts = rest.split('|');
        const packName = clamp(parts[0], 128);
        const publisherGiven = parts.length > 1 ? clamp(parts.slice(1).join('|'), 128) : '';
        const emojisGiven = parts.length > 2 ? parseEmojiList(parts.slice(2).join('|')) : null;
        if (!packName) {
          await reply('Nama paket tidak boleh kosong. Format: sticker set <nama paket> [| <publisher>] [| <emoji ...>]');
          return;
        }
        const saved = saveConfig({
          packName,
          publisher: publisherGiven || cfg.publisher || DEFAULT_PUBLISHER,
          packId: cfg.packId || DEFAULT_PACK_ID,
          emojis: emojisGiven === null ? cfg.emojis : emojisGiven,
        });
        await reply(
          'Setelan sticker disimpan.\n' +
          'Pack name: ' + saved.packName + '\n' +
          'Publisher: ' + saved.publisher + '\n' +
          'Pack id: ' + saved.packId + '\n' +
          'Emojis: ' + emojiText(saved.emojis)
        );
        return;
      }

      if (head === 'reset' || head === 'clear' || head === 'hapus') {
        const saved = saveConfig(defaultConfig());
        await reply(
          'Setelan sticker dikembalikan ke default.\n' +
          'Pack name: ' + saved.packName + '\n' +
          'Publisher: ' + saved.publisher + '\n' +
          'Pack id: ' + saved.packId + '\n' +
          'Emojis: ' + emojiText(saved.emojis)
        );
        return;
      }

      if (head === 'info' || head === 'status' || head === 'setelan') {
        const cfg = loadConfig();
        const infoSrc = await resolveSourcePath(rest);
        if (!infoSrc) {
          await reply(configSummary(cfg));
          return;
        }
        const read = readStickerBuffer(infoSrc);
        if (read.error) {
          await reply(read.error + '\n\n' + configSummary(cfg));
          return;
        }
        await reply(fileMetaSummary(read.src, read.buf));
        return;
      }

      if (head === 'rename' || head === 'exif' || head === 'metadata') {
        if (!rest) {
          await reply(
            'Format rename metadata sticker:\n' +
            'sticker rename "path file.webp" | <pack name> [| <publisher>] [| <emoji ...>]\n' +
            'sticker rename <pack name> [| <publisher>] (pakai stiker yang dikirim/di-reply)\n' +
            'sticker rename publisher <teks>\n' +
            'sticker rename set default <pack name> [| <publisher>] [| <emoji ...>]'
          );
          return;
        }

        const cfg = loadConfig();

        const defCmd = rest.match(/^set\s+default\b\s*([\s\S]*)$/i);
        if (defCmd) {
          const parsed = splitRenameBody(defCmd[1]);
          if (parsed.packName === null && parsed.publisher === null && parsed.emojis === null) {
            await reply('Format: sticker rename set default <pack name> [| <publisher>] [| <emoji ...>]');
            return;
          }
          const saved = saveConfig({
            packName: parsed.packName !== null ? parsed.packName : cfg.packName,
            publisher: parsed.publisher !== null ? parsed.publisher : cfg.publisher,
            packId: cfg.packId || DEFAULT_PACK_ID,
            emojis: parsed.emojis !== null ? parsed.emojis : cfg.emojis,
          });
          await reply(
            'Default metadata sticker disimpan.\n' +
            'Pack name: ' + (saved.packName || '(kosong)') + '\n' +
            'Publisher: ' + (saved.publisher || '(kosong)') + '\n' +
            'Pack id: ' + saved.packId + '\n' +
            'Emojis: ' + emojiText(saved.emojis)
          );
          return;
        }

        const pubCmd = rest.match(/^publisher\b\s*([\s\S]*)$/i);
        if (pubCmd) {
          const publisher = clamp(pubCmd[1], 128);
          if (!publisher) {
            await reply('Format: sticker rename publisher <teks>');
            return;
          }
          await doRename({ path: '', packName: null, publisher, emojis: null });
          return;
        }

        const parsed = splitRenameBody(rest);
        if (parsed.packName === null && parsed.publisher === null && parsed.emojis === null && !parsed.path) {
          await reply('Format: sticker rename ["path file.webp" |] <pack name> [| <publisher>] [| <emoji ...>]');
          return;
        }
        await doRename(parsed);
        return;
      }

      if (head === 'create' || head === 'new' || head === 'buat' || head === 'sticker') {
        await doCreate(rest);
        return;
      }

      await doCreate(rawArgs);
    } catch (e) {
      await reply('Terjadi kesalahan pada sticker: ' + clamp(errText(e), 300));
    }
  },
};