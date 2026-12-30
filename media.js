// Media helpers for posts: detect the real file type from its first bytes (never trust Content-Type),
// and strip location / camera metadata from photos in pure JavaScript (no native image libraries).
//   JPEG: drops EXIF/XMP (APP1), IPTC (APP13), comments and other APPn blocks, MPF/extra images and anything
//         after the end-of-image marker; keeps JFIF, ICC colour profile and Adobe blocks. The EXIF
//         orientation is kept as a tiny new EXIF block so phone photos are not shown sideways.
//   PNG:  drops eXIf, tEXt, zTXt, iTXt and tIME chunks and anything after IEND.
//   WebP: drops EXIF and XMP chunks and clears their flags.
//   GIF and videos are stored as uploaded (see report notes).

const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const VIDEO_MAX_BYTES = 15 * 1024 * 1024;

function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'photo', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'photo', mime: 'image/png' };
  const head6 = buf.toString('latin1', 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return { kind: 'photo', mime: 'image/gif' };
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { kind: 'photo', mime: 'image/webp' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { kind: 'video', mime: 'video/webm' };
  const box = buf.toString('latin1', 4, 8);
  if (box === 'ftyp') {
    const brand = buf.toString('latin1', 8, 12);
    return { kind: 'video', mime: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4' };
  }
  if (['moov', 'mdat', 'wide', 'free', 'skip'].includes(box)) return { kind: 'video', mime: 'video/quicktime' };
  return null;
}

// ----- JPEG -----
function jpegOrientation(seg) {
  // seg = whole APP1 segment starting at FF E1
  try {
    if (seg.toString('latin1', 4, 10) !== 'Exif\0\0') return null;
    const t = 10; // TIFF header start
    const le = seg.toString('latin1', t, t + 2) === 'II';
    const u16 = (o) => (le ? seg.readUInt16LE(o) : seg.readUInt16BE(o));
    const u32 = (o) => (le ? seg.readUInt32LE(o) : seg.readUInt32BE(o));
    const ifd = t + u32(t + 4);
    const n = u16(ifd);
    for (let k = 0; k < n; k++) {
      const e = ifd + 2 + k * 12;
      if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : null; }
    }
  } catch { /* malformed EXIF: ignore */ }
  return null;
}
function orientationSegment(v) {
  const body = Buffer.concat([
    Buffer.from('Exif\0\0', 'latin1'),
    Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8]), // big-endian TIFF, IFD0 at offset 8
    Buffer.from([0x00, 0x01]), // one entry
    Buffer.from([0x01, 0x12, 0x00, 0x03, 0, 0, 0, 1, 0x00, v, 0x00, 0x00]), // Orientation SHORT = v
    Buffer.from([0, 0, 0, 0]) // no next IFD
  ]);
  const len = Buffer.alloc(2); len.writeUInt16BE(body.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xe1]), len, body]);
}
function stripJpeg(buf) {
  const out = [buf.subarray(0, 2)];
  let i = 2, orientation = null, insertAt = 1;
  while (i < buf.length - 1) {
    if (buf[i] !== 0xff) throw new Error('bad jpeg');
    const m = buf[i + 1];
    if (m === 0xff) { i += 1; continue; }
    if (m === 0xd9) { out.push(buf.subarray(i, i + 2)); return finishJpeg(out, orientation, insertAt); }
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    if (i + 4 > buf.length) throw new Error('bad jpeg');
    const len = buf.readUInt16BE(i + 2);
    const end = i + 2 + len;
    if (len < 2 || end > buf.length) throw new Error('bad jpeg');
    const seg = buf.subarray(i, end);
    if (m === 0xda) { // start of scan: copy entropy-coded data up to the next real marker
      let j = end;
      while (j < buf.length - 1 && !(buf[j] === 0xff && buf[j + 1] !== 0x00 && buf[j + 1] !== 0xff && !(buf[j + 1] >= 0xd0 && buf[j + 1] <= 0xd7))) j++;
      out.push(buf.subarray(i, j));
      i = j;
      continue;
    }
    let keep = true;
    if (m === 0xe1) { orientation = orientation || jpegOrientation(seg); keep = false; } // EXIF / XMP
    else if (m === 0xe2) keep = seg.toString('latin1', 4, 16) === 'ICC_PROFILE\0'; // drop MPF / FlashPix
    else if (m >= 0xe3 && m <= 0xef) keep = m === 0xee; // keep Adobe only
    else if (m === 0xfe) keep = false; // comment
    if (keep) { out.push(seg); if (m === 0xe0 && out.length === 2) insertAt = 2; }
    i = end;
  }
  return finishJpeg(out, orientation, insertAt); // truncated file: keep what we have
}
function finishJpeg(out, orientation, insertAt) {
  if (orientation && orientation !== 1) out.splice(insertAt, 0, orientationSegment(orientation));
  return Buffer.concat(out);
}

// ----- PNG -----
const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
function stripPng(buf) {
  const out = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const end = i + 12 + len;
    if (end > buf.length) throw new Error('bad png');
    if (!PNG_DROP.has(type)) out.push(buf.subarray(i, end));
    i = end;
    if (type === 'IEND') break;
  }
  return Buffer.concat(out);
}

// ----- WebP -----
function stripWebp(buf) {
  const chunks = [];
  let i = 12;
  while (i + 8 <= buf.length) {
    const type = buf.toString('latin1', i, i + 4);
    const len = buf.readUInt32LE(i + 4);
    const end = Math.min(buf.length, i + 8 + len + (len % 2));
    if (type !== 'EXIF' && type !== 'XMP ') {
      let c = Buffer.from(buf.subarray(i, end));
      if (type === 'VP8X' && c.length > 8) c[8] &= ~(0x08 | 0x04); // clear EXIF + XMP flags
      chunks.push(c);
    }
    i = end;
  }
  const body = Buffer.concat(chunks);
  const head = Buffer.from('RIFF0000WEBP', 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}

function stripMetadata(buf, mime) {
  try {
    if (mime === 'image/jpeg') return stripJpeg(buf);
    if (mime === 'image/png') return stripPng(buf);
    if (mime === 'image/webp') return stripWebp(buf);
  } catch { throw new Error('That image file looks damaged. Try another one.'); }
  return buf;
}

// Check an upload and return { kind, mime, data } ready to store.
function prepareUpload(buf) {
  if (!buf || !Buffer.isBuffer(buf) || !buf.length) throw new Error('Choose a photo or video to post.');
  const t = sniff(buf);
  if (!t) throw new Error('Upload a JPEG, PNG, WebP or GIF photo, or a WebM, MP4 or MOV video.');
  if (t.kind === 'photo' && buf.length > PHOTO_MAX_BYTES) throw new Error('Photos must be under 5 MB.');
  if (t.kind === 'video' && buf.length > VIDEO_MAX_BYTES) throw new Error('Videos must be under 15 MB (about 60 seconds).');
  const data = t.kind === 'photo' ? stripMetadata(buf, t.mime) : buf;
  return { kind: t.kind, mime: t.mime, data };
}

// Send stored bytes with HTTP range support (video seeking on iOS/Safari needs it).
function sendBytes(req, res, buf, mime, cacheControl) {
  const total = buf.length;
  res.setHeader('Content-Type', mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    let start, end;
    if (m[1]) { start = parseInt(m[1], 10); end = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1; }
    else { start = Math.max(0, total - parseInt(m[2], 10)); end = total - 1; } // suffix range: last N bytes
    if (start >= total || start > end) { res.status(416).setHeader('Content-Range', `bytes */${total}`); return res.end(); }
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', end - start + 1);
    return res.end(buf.subarray(start, end + 1));
  }
  res.setHeader('Content-Length', total);
  res.end(buf);
}

module.exports = { sniff, stripMetadata, prepareUpload, sendBytes, PHOTO_MAX_BYTES, VIDEO_MAX_BYTES, orientationSegment, jpegOrientation };
