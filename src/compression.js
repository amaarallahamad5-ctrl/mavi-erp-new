'use strict';
/* Streaming response compression (gzip + brotli) with zero dependencies.

   Why this exists: the storefront HTML is ~120 KB of markup + CSS + JS. Without
   `Content-Encoding` every visitor downloads it raw on every visit, which shows
   up as a bad LCP/TTFB budget in PageSpeed and is the single cheapest SEO
   performance win available.

   Design notes / gotchas handled here:
   - We wrap `res.write` / `res.end` instead of using a transform stream, so the
     body that Express already buffered (and the ETag it already computed from
     the *uncompressed* bytes) stays untouched — strong validators keep working
     and `If-None-Match` still yields 304 with no body at all.
   - `Content-Length` is dropped the moment we decide to compress; otherwise the
     client waits for bytes that will never arrive. `Vary: Accept-Encoding` is
     always set so shared caches do not hand gzip bodies to brotli clients.
   - Only compressible media types are touched: images, video, fonts and
     octet-stream pass through untouched (compressing a JPEG is pure waste).
   - Responses shorter than 1 KB are left alone (gzip overhead would dominate).
   - `no-transform` proxies and clients that do not advertise an encoding are
     honoured — those responses are byte-for-byte what they were before.
*/
const zlib = require('zlib');

const MIN_BYTES = 1024;
const COMPRESSIBLE = /^(?:text\/|application\/(?:json|xml|javascript|ld\+json|manifest\+json|rss\+xml|atom\+xml|x-ndjson)|image\/svg\+xml)/;

/* Pick the best encoding the client actually asked for, honouring `q=0`
   (a client sending `br;q=0` must never receive br). Preference order is
   brotli → gzip because it compresses ~15% better at a similar CPU cost. */
function pickEncoding(header) {
  const raw = String(header || '').toLowerCase();
  if (!raw) return null;
  let br = false;
  let gzip = false;
  for (const part of raw.split(',')) {
    const segments = part.split(';');
    const name = segments[0].trim();
    const qParam = segments.slice(1).map((s) => s.trim()).find((s) => s.startsWith('q='));
    const quality = qParam ? Number.parseFloat(qParam.slice(2)) : 1;
    if (!Number.isFinite(quality) || quality <= 0) continue;
    if (name === '*') { br = true; gzip = true; continue; }
    if (name === 'br') br = true;
    else if (name === 'gzip' || name === 'x-gzip') gzip = true;
    /* `identity` is always allowed and never preferred — nothing to record. */
  }
  if (br && typeof zlib.createBrotliCompress === 'function') return 'br';
  if (gzip) return 'gzip';
  return null;
}

function appendVary(res, value) {
  const current = res.getHeader('Vary');
  if (current === undefined || current === null) return res.setHeader('Vary', value);
  const parts = String(current).split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.some((p) => p.toLowerCase() === value.toLowerCase())) return;
  res.setHeader('Vary', parts.concat(value).join(', '));
}

module.exports = function compression() {
  return function maviCompression(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (String(req.headers['cache-control'] || '').toLowerCase().includes('no-transform')) return next();
    const wanted = pickEncoding(req.headers['accept-encoding']);
    if (!wanted) return next();

    let decided = false;
    let active = false;
    let endRequested = false;
    let pendingEnd = null;
    let stream = null;
    /* True when we returned `false` from res.write because the COMPRESSOR was
       full. Node's `stream.pipe(res)` treats that as "the socket is full" and
       waits for `res` to emit `drain` before writing again — but a real drain
       only ever comes from the socket, which we are not writing to yet. Without
       this synthetic drain the pipe never resumes and the response hangs
       forever (seen on /admin/, the only sendFile()-streamed HTML route). */
    let sourceBlocked = false;

    const rawWrite = res.write;
    const rawEnd = res.end;

    const finish = () => {
      if (res.writableEnded) return;
      const cb = pendingEnd;
      pendingEnd = null;
      if (typeof cb === 'function') rawEnd.call(res, cb);
      else rawEnd.call(res);
    };

    const decide = () => {
      if (decided) return active;
      decided = true;
      if (res.headersSent) return active; // headers already on the wire: too late, stay transparent
      const status = res.statusCode;
      if (status < 200 || status === 204 || status === 304) return active;
      if (res.getHeader('content-encoding')) return active;
      const type = String(res.getHeader('content-type') || '');
      if (!COMPRESSIBLE.test(type)) return active;
      const declared = res.getHeader('content-length');
      if (declared !== undefined && declared !== null && Number(declared) < MIN_BYTES) return active;

      active = true;
      if (declared !== undefined) res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', wanted);
      appendVary(res, 'Accept-Encoding');

      stream = wanted === 'br'
        ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
        : zlib.createGzip({ level: 6 });

      stream.on('data', (chunk) => {
        if (!rawWrite.call(res, chunk)) stream.pause();
      });
      res.on('drain', () => { if (stream) stream.resume(); });
      /* The compressor accepted everything it was given: tell a waiting
         pipe() that the destination can take more, exactly as the socket
         would have done. */
      stream.on('drain', () => {
        if (!sourceBlocked) return;
        sourceBlocked = false;
        if (!res.writableEnded) res.emit('drain');
      });
      stream.on('end', () => { if (endRequested) finish(); });
      // A compressor failure after bytes are on the wire cannot be reported as a
      // clean 5xx; the safest move is to close the (already truncated) response
      // rather than leave the socket hanging until the client times out.
      stream.on('error', () => { if (endRequested) finish(); else res.destroy(); });
      return active;
    };

    res.write = function compressedWrite(chunk, encoding, cb) {
      if (typeof encoding === 'function') { cb = encoding; encoding = undefined; }
      if (!decide() || !active) {
        return encoding === undefined ? rawWrite.call(res, chunk, cb) : rawWrite.call(res, chunk, encoding, cb);
      }
      const accepted = encoding === undefined ? stream.write(chunk, cb) : stream.write(chunk, encoding, cb);
      if (accepted === false) sourceBlocked = true;
      return accepted;
    };

    res.end = function compressedEnd(chunk, encoding, cb) {
      if (typeof chunk === 'function') { cb = chunk; chunk = undefined; encoding = undefined; }
      else if (typeof encoding === 'function') { cb = encoding; encoding = undefined; }
      if (!decide() || !active) {
        if (chunk === undefined) return encoding === undefined ? rawEnd.call(res, cb) : rawEnd.call(res, encoding, cb);
        return encoding === undefined ? rawEnd.call(res, chunk, cb) : rawEnd.call(res, chunk, encoding, cb);
      }
      endRequested = true;
      pendingEnd = cb || null;
      if (chunk === undefined || chunk === null) stream.end();
      else if (encoding === undefined) stream.write(chunk);
      else stream.write(chunk, encoding);
      if (chunk !== undefined && chunk !== null) stream.end();
      return res;
    };

    next();
  };
};

module.exports.pickEncoding = pickEncoding;
