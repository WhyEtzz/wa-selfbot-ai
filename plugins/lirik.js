const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const TIMEOUT_MS = 12000;
const MAX_LEN = 3500;
const MIN_LEN = 200;

function withTimeout() {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  return { signal: ctrl.signal, stop: () => clearTimeout(id) };
}

async function fetchJSON(url) {
  const t = withTimeout();
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' },
      signal: t.signal,
      redirect: 'follow'
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    t.stop();
  }
}

async function fetchText(url) {
  const t = withTimeout();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      signal: t.signal,
      redirect: 'follow'
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    t.stop();
  }
}

function decodeEntities(str) {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)))
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function stripTitleSuffix(title) {
  return String(title || '')
    .replace(/\s*[\(\[][^)\]]*(official|lyric|video|audio|remaster|hd|hq)[^)\]]*[\)\]]/gi, '')
    .replace(/\s+lyrics$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanLyrics(text) {
  if (!text) return '';
  let s = String(text).replace(/\r\n?/g, '\n');
  s = s
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n');
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  return s;
}

function isValidLyrics(text) {
  if (!text || typeof text !== 'string') return false;
  const s = text.trim();
  if (s.length <= MIN_LEN) return false;
  if (/^(404|not found|no lyrics|lyrics not found|nothing found)/i.test(s)) return false;
  if (/lyrics not found|couldn'?t find|no results? found|unable to find|song not found|invalid/i.test(s)) return false;
  return true;
}

function splitCandidate(text) {
  const m = text.match(/\s+[-–—]\s+/);
  if (!m) return null;
  const idx = text.search(/\s+[-–—]\s+/);
  const left = text.slice(0, idx).trim();
  const right = text.slice(idx).replace(/^\s+[-–—]\s+/, '').trim();
  if (!left || !right) return null;
  return { left, right };
}

async function suggestFirst(query) {
  const data = await fetchJSON('https://api.lyrics.ovh/suggest/' + encodeURIComponent(query));
  const first = data && Array.isArray(data.data) ? data.data[0] : null;
  if (!first) return null;
  const artist = (first.artist && first.artist.name) || '';
  const title = first.title || '';
  if (!artist || !title) return null;
  return { artist: artist.trim(), title: title.trim() };
}

async function geniusLyrics(ctx, query, directUrl) {
  let url = directUrl || '';
  if (!url) {
    const data = await fetchJSON('https://genius.com/api/search/multi?q=' + encodeURIComponent(query));
    const sections = (data && data.response && data.response.sections) || [];
    const songs = [];
    for (const section of sections) {
      for (const hit of section.hits || []) {
        if (hit.type === 'song' && hit.result && hit.result.url) songs.push(hit.result);
      }
    }
    if (!songs.length) throw new Error('tidak ada hasil pencarian');
    url = songs[0].url;
  }
  const html = await fetchText(url);
  const $ = ctx.cheerio.load(html);
  const parts = [];
  $('div[data-lyrics-container="true"]').each((i, el) => {
    const $el = $(el);
    $el.find('br').replaceWith('\n');
    parts.push($el.text());
  });
  let lyrics = parts.join('\n');
  if (!lyrics || !lyrics.trim()) {
    const fallbackHtml = html.replace(/<br\s*\/?>/gi, '\n');
    const blocks = fallbackHtml.split(/data-lyrics-container="true"[^>]*>/i).slice(1);
    if (blocks.length) {
      lyrics = blocks
        .map((b) => decodeEntities(b.split(/<\/div>\s*<div[^>]*data-lyrics-container/i)[0].replace(/<[^>]+>/g, ' ')))
        .join('\n');
    }
  }
  lyrics = cleanLyrics(lyrics);
  let title = '';
  let artist = '';
  const rawTitle = $('h1').first().text().trim();
  if (rawTitle) title = stripTitleSuffix(rawTitle);
  const artistText = $('a[href*="/artists/"]').first().text().trim();
  if (artistText) artist = artistText;
  if (!isValidLyrics(lyrics)) throw new Error('lirik tidak valid');
  return { title, artist, lyrics };
}

export default {
  name: 'lirik',
  desc: 'Mencari lirik lagu dari beberapa sumber (multi-source fallback)',
  usage: 'lirik <judul> | lirik <artis> - <judul> | lirik <judul> - <artis> | lirik <judul> by <artis> | lirik <judul> oleh <artis> | lirik <URL genius> | lirik cari <kata kunci>',
  async run(ctx) {
    const raw = String(ctx.args || '').trim();

    if (!raw) {
      return ctx.reply(
        '*Format pencarian lirik*\n\n' +
          '• lirik <judul lagu>\n' +
          '• lirik <artis> - <judul>\n' +
          '• lirik <judul> - <artis>\n' +
          '• lirik <judul> by <artis>\n' +
          '• lirik <url genius>\n' +
          '• lirik cari <kata kunci>'
      );
    }

    if (/^cari\b/i.test(raw)) {
      const keyword = raw.replace(/^cari\b/i, '').trim();
      if (!keyword) return ctx.reply('Format: lirik cari <kata kunci>');
      try {
        const data = await fetchJSON('https://api.lyrics.ovh/suggest/' + encodeURIComponent(keyword));
        const list = (data && Array.isArray(data.data) ? data.data : []).slice(0, 5);
        if (!list.length) return ctx.reply('Tidak ada hasil untuk "' + keyword + '".');
        const lines = list.map((item, i) => {
          const t = stripTitleSuffix(item.title || '?');
          const a = (item.artist && item.artist.name) || '?';
          return i + 1 + '. ' + t + ' - ' + a;
        });
        return ctx.reply(
          '*Hasil pencarian:* ' + keyword + '\n\n' + lines.join('\n') + '\n\n_Pakai: lirik artis - judul_'
        );
      } catch (e) {
        return ctx.reply('Gagal mencari daftar lagu: ' + (e && e.message ? e.message : 'error jaringan'));
      }
    }

    let query = raw.replace(/\s+/g, ' ').trim();
    let directUrl = '';
    const guessed = [];

    if (/^https?:\/\/\S+$/i.test(query)) {
      let parsed;
      try {
        parsed = new URL(query);
      } catch {
        return ctx.reply('URL tidak valid.');
      }
      const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
      if (/(^|\.)genius\.com$/i.test(host)) directUrl = parsed.href;
      const segments = parsed.pathname.split('/').filter(Boolean);
      let slug = segments.length ? segments[segments.length - 1] : '';
      slug = slug.replace(/\.html?$/i, '').replace(/-lyrics$/i, '').replace(/lyrics$/i, '');
      slug = slug.replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!slug) {
        if (directUrl) {
          slug = (parsed.pathname.split('/').filter(Boolean)[1] || '').replace(/[-_+]+/g, ' ').trim();
        }
      }
      if (!slug) return ctx.reply('Tidak bisa mengambil judul lagu dari URL tersebut.');
      query = slug;
      const words = slug.split(' ');
      if (words.length > 1) guessed.push({ artist: words[0], title: words.slice(1).join(' ') });
    }

    const byMatch = query.match(/^(.+?)\s+(?:by|oleh)\s+(.+)$/i);
    if (byMatch) {
      const left = byMatch[1].trim();
      const right = byMatch[2].trim();
      if (left && right) {
        guessed.push({ artist: right, title: left });
        guessed.push({ artist: left, title: right });
        query = left + ' ' + right;
      }
    }

    const sep = splitCandidate(query);
    if (sep) {
      guessed.push({ artist: sep.left, title: sep.right });
      guessed.push({ artist: sep.right, title: sep.left });
    }

    const seen = new Set();
    const candidates = guessed.filter((c) => {
      const key = (c.artist + '::' + c.title).toLowerCase();
      if (!c.artist || !c.title || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (!candidates.length) {
      try {
        const g = await suggestFirst(query);
        if (g) candidates.push(g);
      } catch {
        // abaikan, sumber berbasis query masih bisa dipakai
      }
    }

    const tried = [];
    const sources = [
      {
        name: 'lyrics.ovh',
        run: async () => {
          if (!candidates.length) throw new Error('artist/title tidak diketahui');
          let lastErr = null;
          for (const c of candidates) {
            try {
              const data = await fetchJSON(
                'https://api.lyrics.ovh/v1/' + encodeURIComponent(c.artist) + '/' + encodeURIComponent(c.title)
              );
              const lyrics = data && typeof data.lyrics === 'string' ? cleanLyrics(data.lyrics) : '';
              if (isValidLyrics(lyrics)) {
                return { title: c.title, artist: c.artist, lyrics };
              }
              lastErr = new Error('lirik tidak valid');
            } catch (e) {
              lastErr = e;
            }
          }
          throw lastErr || new Error('gagal');
        }
      },
      {
        name: 'some-random-api',
        run: async () => {
          const data = await fetchJSON('https://some-random-api.com/lyrics?title=' + encodeURIComponent(query));
          const lyrics = data && typeof data.lyrics === 'string' ? cleanLyrics(data.lyrics) : '';
          if (!isValidLyrics(lyrics)) throw new Error('lirik tidak valid');
          return {
            title: stripTitleSuffix(data.title || ''),
            artist: String(data.author || '').trim(),
            lyrics
          };
        }
      },
      {
        name: 'popcat',
        run: async () => {
          const data = await fetchJSON('https://api.popcat.xyz/lyrics?song=' + encodeURIComponent(query));
          const lyrics = data && typeof data.lyrics === 'string' ? cleanLyrics(data.lyrics) : '';
          if (!isValidLyrics(lyrics)) throw new Error('lirik tidak valid');
          return {
            title: stripTitleSuffix(data.title || ''),
            artist: String(data.artist || '').trim(),
            lyrics
          };
        }
      },
      {
        name: 'lyrist',
        run: async () => {
          if (!candidates.length) throw new Error('artist/title tidak diketahui');
          let lastErr = null;
          for (const c of candidates) {
            try {
              const data = await fetchJSON(
                'https://lyrist.vercel.app/api/' + encodeURIComponent(c.title) + '/' + encodeURIComponent(c.artist)
              );
              const lyrics = data && typeof data.lyrics === 'string' ? cleanLyrics(data.lyrics) : '';
              if (isValidLyrics(lyrics)) {
                return {
                  title: stripTitleSuffix(data.title || c.title),
                  artist: String(data.artist || c.artist).trim(),
                  lyrics
                };
              }
              lastErr = new Error('lirik tidak valid');
            } catch (e) {
              lastErr = e;
            }
          }
          throw lastErr || new Error('gagal');
        }
      },
      {
        name: 'genius',
        run: async () => geniusLyrics(ctx, query, directUrl)
      }
    ];

    let found = null;
    let sourceName = '';

    for (const source of sources) {
      tried.push(source.name);
      try {
        const result = await source.run();
        if (result && isValidLyrics(result.lyrics)) {
          found = result;
          sourceName = source.name;
          break;
        }
      } catch {
        // lanjut ke sumber berikutnya
      }
    }

    if (!found) {
      return ctx.reply(
        'Lirik tidak ditemukan di semua sumber yang dicoba. Coba tulis dengan format: lirik artis - judul\n\n' +
          '*Sumber yang dicoba:* ' +
          tried.join(', ')
      );
    }

    const title = stripTitleSuffix(found.title || query) || query;
    const artist = String(found.artist || '').trim();
    let lyrics = cleanLyrics(found.lyrics);

    if (lyrics.length > MAX_LEN) {
      lyrics = lyrics.slice(0, MAX_LEN).replace(/\s+\S*$/, '') + '\n\n... (dipotong)';
    }

    const header = '*' + title + '*' + (artist ? '\n' + artist : '');
    const footer = '\n\n_(sumber: ' + sourceName + ')_';

    return header + '\n\n' + lyrics + footer;
  }
};