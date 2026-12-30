// Media helpers for posts: detect the real file type from its first bytes (never trust Content-Type),
// and strip location / camera metadata from photos in pure JavaScript (no native image libraries).
//   JPEG: drops EXIF/XMP (APP1), IPTC (APP13), comments and other APPn blocks, MPF/extra images and anything
//         after the end-of-image marker; keeps JFIF, ICC colour profile and Adobe blocks. The EXIF
//         orientation is kept as a tiny new EXIF block so phone photos are not shown sideways.
//   PNG:  drops eXIf, tEXt, zTXt, iTXt and tIME chunks and anything after IEND.
//   WebP: drops EXIF and XMP chunks and clears their flags.
//   GIF, videos and music (MP3, M4A/AAC, WAV, OGG) are stored as uploaded.

const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const VIDEO_MAX_BYTES = 15 * 1024 * 1024;
const AUDIO_MAX_BYTES = 10 * 1024 * 1024; // music posts (beta)
const REPLAY_MAX_BYTES = 40 * 1024 * 1024; // a Go Live replay posted as a video (up to 10 minutes)
const COVER_MAX_BYTES = 2 * 1024 * 1024; // music cover art
const PREVIEW_MAX_BYTES = 64 * 1024; // tiny blurred preview of a paid post (made in the browser)
const AUDIO_BRANDS = new Set(['M4A ', 'M4B ', 'M4P ']);

function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'photo', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'photo', mime: 'image/png' };
  const head6 = buf.toString('latin1', 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return { kind: 'photo', mime: 'image/gif' };
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { kind: 'photo', mime: 'image/webp' };
  // ----- audio (music posts) -----
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE') return { kind: 'music', mime: 'audio/wav' };
  if (buf.toString('latin1', 0, 4) === 'OggS') return { kind: 'music', mime: 'audio/ogg' };
  if (buf.toString('latin1', 0, 3) === 'ID3') return { kind: 'music', mime: 'audio/mpeg' };
  if (buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) return { kind: 'music', mime: 'audio/aac' }; // raw AAC (ADTS)
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && ((buf[1] >> 1) & 3) !== 0) return { kind: 'music', mime: 'audio/mpeg' }; // MP3 frame
  if (buf.toString('latin1', 4, 8) === 'ftyp' && AUDIO_BRANDS.has(buf.toString('latin1', 8, 12))) return { kind: 'music', mime: 'audio/mp4' };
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

// MP4 container with any video track ('vide' handler)? Used to tell an .m4a with a generic brand (isom, mp42)
// from a real video, so a video can't be posted as "music".
function mp4HasVideo(buf) {
  let i = buf.indexOf('hdlr', 0, 'latin1');
  while (i !== -1) {
    if (buf.toString('latin1', i + 12, i + 16) === 'vide') return true;
    i = buf.indexOf('hdlr', i + 4, 'latin1');
  }
  return false;
}

// Check an upload and return { kind, mime, data } ready to store.
// asMusic: the poster picked "Music", so only an audio file is accepted (an .m4a with a generic MP4 brand is
// accepted as audio when it has no video track).
// asReel: the poster picked "Reel", so only a video is accepted (stored as kind 'reel').
function prepareUpload(buf, { asMusic = false, asReel = false, asReplay = false } = {}) {
  if (!buf || !Buffer.isBuffer(buf) || !buf.length) throw new Error(asMusic ? 'Choose a song to post.' : asReel ? 'Record or choose a video for your reel.' : asReplay ? 'Your live replay is empty.' : 'Choose a photo or video to post.');
  let t = sniff(buf);
  // asReplay: the replay of the poster's own Go Live stream (recorded in their browser), stored as a video post.
  if (asReplay) {
    if (!t || t.kind !== 'video') throw new Error('Live replays must be a WebM or MP4 video.');
    if (buf.length > REPLAY_MAX_BYTES) throw new Error('Live replays must be under 40 MB. Trim it shorter.');
    return { kind: 'video', mime: t.mime, data: buf };
  }
  if (asReel) {
    if (!t || t.kind !== 'video') throw new Error('Reels must be a WebM, MP4 or MOV video.');
    if (buf.length > VIDEO_MAX_BYTES) throw new Error('Reels must be under 15 MB during the beta (about 60 seconds).');
    return { kind: 'reel', mime: t.mime, data: buf };
  }
  if (asMusic) {
    if (t && t.kind === 'video' && buf.toString('latin1', 4, 8) === 'ftyp' && !mp4HasVideo(buf)) t = { kind: 'music', mime: 'audio/mp4' };
    if (!t || t.kind !== 'music') throw new Error('Upload an MP3, M4A/AAC, WAV or OGG audio file.');
  }
  if (t && t.kind === 'music' && !asMusic) throw new Error('That looks like an audio file. To post a song, pick Music.');
  if (!t) throw new Error('Upload a JPEG, PNG, WebP or GIF photo, or a WebM, MP4 or MOV video.');
  if (t.kind === 'music' && buf.length > AUDIO_MAX_BYTES) throw new Error('Songs must be under 10 MB during the beta.');
  if (t.kind === 'photo' && buf.length > PHOTO_MAX_BYTES) throw new Error('Photos must be under 5 MB.');
  if (t.kind === 'video' && buf.length > VIDEO_MAX_BYTES) throw new Error('Videos must be under 15 MB (about 60 seconds).');
  const data = t.kind === 'photo' ? stripMetadata(buf, t.mime) : buf;
  return { kind: t.kind, mime: t.mime, data };
}

// Length of a video in milliseconds, read from the file itself, or null when the file doesn't say.
//   MP4 / MOV: the movie header ('mvhd': timescale + duration, version 0 or 1).
//   WebM: Segment Info Duration (float, in TimecodeScale units; default 1 ms). Browser recordings (MediaRecorder)
//         often leave it out, so the caller falls back to the length the browser measured.
function videoDurationMs(buf) {
  if (!buf || buf.length < 12) return null;
  try {
    const t = sniff(buf);
    if (!t || t.kind !== 'video') return null;
    if (t.mime === 'video/webm') {
      const head = buf.subarray(0, Math.min(buf.length, 256 * 1024));
      let scale = 1000000;
      const ts = head.indexOf(Buffer.from([0x2a, 0xd7, 0xb1]));
      if (ts !== -1) {
        const sz = head[ts + 3] >= 0x80 ? head[ts + 3] & 0x7f : 0; // element size: a 1-byte vint (0x8N) in practice
        if (sz > 0 && sz <= 6) { let v = 0; for (let k = 0; k < sz; k++) v = v * 256 + head[ts + 4 + k]; if (v > 0) scale = v; }
      }
      const d = head.indexOf(Buffer.from([0x44, 0x89]));
      if (d === -1) return null;
      const sz = head[d + 2];
      let units = null;
      if (sz === 0x88) units = head.readDoubleBE(d + 3);
      else if (sz === 0x84) units = head.readFloatBE(d + 3);
      if (units == null || !Number.isFinite(units) || units <= 0) return null;
      return Math.round((units * scale) / 1e6);
    }
    let i = buf.indexOf('mvhd', 0, 'latin1');
    while (i !== -1) {
      const v = buf[i + 4];
      let scale, dur;
      if (v === 0 && i + 24 <= buf.length) { scale = buf.readUInt32BE(i + 16); dur = buf.readUInt32BE(i + 20); }
      else if (v === 1 && i + 36 <= buf.length) { scale = buf.readUInt32BE(i + 24); dur = Number(buf.readBigUInt64BE(i + 28)); }
      if (scale > 0 && dur >= 0 && dur !== 0xffffffff) return Math.round((dur / scale) * 1000);
      i = buf.indexOf('mvhd', i + 4, 'latin1');
    }
  } catch { /* malformed: unknown length */ }
  return null;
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

// A small image (music cover art, or a paid post's blurred preview): JPEG, PNG or WebP, metadata stripped.
function prepareImage(buf, maxBytes, what) {
  const t = sniff(buf);
  if (!t || !['image/jpeg', 'image/png', 'image/webp'].includes(t.mime)) throw new Error(`Use a JPEG, PNG or WebP image for the ${what}.`);
  if (buf.length > maxBytes) throw new Error(`The ${what} must be under ${maxBytes >= 1024 * 1024 ? (maxBytes / 1024 / 1024) + ' MB' : Math.round(maxBytes / 1024) + ' KB'}.`);
  return { mime: t.mime, data: stripMetadata(buf, t.mime) };
}

module.exports = { sniff, stripMetadata, prepareUpload, videoDurationMs, prepareImage, mp4HasVideo, sendBytes, PHOTO_MAX_BYTES, VIDEO_MAX_BYTES, AUDIO_MAX_BYTES, REPLAY_MAX_BYTES, COVER_MAX_BYTES, PREVIEW_MAX_BYTES, orientationSegment, jpegOrientation };
