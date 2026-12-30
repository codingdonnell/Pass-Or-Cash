// Metered Global Cloud SFU (https://www.metered.ca/docs/metered-global-cloud-sfu/quickstart): server-side REST calls only.
// The SFU App ID goes in the URL path and the Secret in "Authorization: Bearer"; both come from env and never reach a browser.
// Env: METERED_SFU_APP_ID, METERED_SFU_SECRET (Metered dashboard → TURN Server & SFU → Global Cloud SFU → your app's card).
const HOST = 'https://global.sfu.metered.ca';
const STUN = 'stun:stun.metered.ca:80'; // only STUN is needed to reach the SFU

function creds() {
  const appId = String(process.env.METERED_SFU_APP_ID || '').trim();
  const secret = String(process.env.METERED_SFU_SECRET || '').trim();
  if (!appId || !secret || !/^[A-Za-z0-9_-]{4,100}$/.test(appId)) return null;
  return { appId, secret };
}
const enabled = () => !!creds();

async function call(method, path, body) {
  const c = creds();
  if (!c) throw Object.assign(new Error("Live streaming isn't set up yet."), { status: 503 });
  let r;
  try {
    r = await fetch(`${HOST}/api/sfu/${encodeURIComponent(c.appId)}${path}`, {
      method,
      headers: { Authorization: `Bearer ${c.secret}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    });
  } catch (e) {
    console.error('SFU request failed:', method, path.replace(/session\/[^/]+/, 'session/…'), e.message); // never logs the secret
    throw Object.assign(new Error('The live video service is not answering. Try again in a moment.'), { status: 502 });
  }
  const text = await r.text();
  if (!r.ok) {
    console.error('SFU error:', method, path.replace(/session\/[^/]+/, 'session/…'), r.status, text.slice(0, 200));
    throw Object.assign(new Error(`The live video service refused the request (HTTP ${r.status}).`), { status: 502 });
  }
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
}

// A session description from the browser: { type: 'offer' | 'answer', sdp }.
function cleanSdp(d, type) {
  if (!d || typeof d !== 'object' || d.type !== type || typeof d.sdp !== 'string' || !d.sdp.startsWith('v=0') || d.sdp.length > 100000) {
    throw Object.assign(new Error('Bad video connection data.'), { status: 400 });
  }
  return { type: d.type, sdp: d.sdp };
}
const answerOf = (j) => {
  const d = j && j.sessionDescription;
  if (!d || typeof d.sdp !== 'string') throw Object.assign(new Error('The live video service sent an unexpected answer.'), { status: 502 });
  return { type: d.type, sdp: d.sdp };
};

// Create Session: browser offer in, SFU answer + sessionId out.
async function newSession(offer, metadata) {
  const j = await call('POST', '/session/new', { sessionDescription: cleanSdp(offer, 'offer'), metadata: String(metadata || '').slice(0, 200) });
  if (!j.sessionId) throw Object.assign(new Error('The live video service sent an unexpected answer.'), { status: 502 });
  return { sessionId: String(j.sessionId), answer: answerOf(j) };
}
// Publish Track: tracks = [{ trackId, mid, customTrackName }], with the new offer after adding them.
async function publish(sessionId, tracks, offer) {
  return answerOf(await call('POST', `/session/${encodeURIComponent(sessionId)}/track/publish`, { tracks, sessionDescription: cleanSdp(offer, 'offer') }));
}
// Fetch Tracks of a session: [{ trackId, mid, trackKind, customTrackName }]
async function tracks(sessionId) {
  const j = await call('GET', `/session/${encodeURIComponent(sessionId)}/tracks`);
  return Array.isArray(j) ? j.filter((t) => t && t.trackId).map((t) => ({ trackId: String(t.trackId), trackKind: t.trackKind || null })) : [];
}
// Subscribe Track: returns the SFU's offer, which the browser answers (then renegotiate).
async function subscribe(sessionId, remoteSessionId, trackIds) {
  const j = await call('POST', `/session/${encodeURIComponent(sessionId)}/track/subscribe`,
    { tracks: trackIds.map((id) => ({ remoteSessionId, remoteTrackId: id })) });
  const d = j && j.sessionDescription;
  if (!d || typeof d.sdp !== 'string') throw Object.assign(new Error('The live video service sent an unexpected answer.'), { status: 502 });
  return { offer: { type: d.type || 'offer', sdp: d.sdp }, renegotiate: j.immediateRenegotiationRequired !== false };
}
async function renegotiate(sessionId, answer) {
  await call('PUT', `/session/${encodeURIComponent(sessionId)}/renegotiate`, { sessionDescription: cleanSdp(answer, 'answer') });
}

module.exports = { HOST, STUN, enabled, newSession, publish, tracks, subscribe, renegotiate, cleanSdp };
