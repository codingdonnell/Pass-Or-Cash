// Isekai update 2: pure rules for reputation, crime & law, stealing, trades, the event randomizer, shop upkeep and land
// taxes. No I/O: the game server and the tests call these. All money here is in-game gold, never real tokens.
const G = require('./data');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const REP_MIN = -1000, REP_MAX = 1000;

// ---------- reputation ----------
function defaultStanding() { return { karma: 0, rep: { townsfolk: 0, guards: 0, merchants: 0, bandits: 0 }, bounty: 0, jailUntil: 0, bank: 0 }; }
function normStanding(s) {
  const d = defaultStanding(); const o = s || {};
  const rep = {}; for (const f of Object.keys(G.FACTIONS)) rep[f] = clamp(Math.round(Number(o.rep?.[f]) || 0), REP_MIN, REP_MAX);
  return { karma: clamp(Math.round(Number(o.karma) || 0), REP_MIN, REP_MAX), rep, bounty: clamp(Math.round(Number(o.bounty) || 0), 0, G.LAW.maxBounty),
    jailUntil: Number(o.jailUntil) || 0, bank: clamp(Math.floor(Number(o.bank) || 0), 0, G.BANK_MAX) || d.bank };
}
// Applies a deed or crime to karma + faction standing. Returns the change (for the client's "+5 Townsfolk" toasts).
function applyDeed(st, key, mult = 1) {
  const D = G.DEEDS[key]; if (!D) throw new Error('Unknown deed: ' + key);
  const out = {};
  for (const [k, v] of Object.entries(D)) {
    const n = Math.round(v * mult); if (!n) continue;
    if (k === 'karma') { const b = st.karma; st.karma = clamp(st.karma + n, REP_MIN, REP_MAX); out.karma = st.karma - b; }
    else { const b = st.rep[k] || 0; st.rep[k] = clamp(b + n, REP_MIN, REP_MAX); out[k] = st.rep[k] - b; }
  }
  return out;
}
function titleFor(karma) { return G.TITLES.find((t) => karma >= t.min) || G.TITLES[G.TITLES.length - 1]; }
function wantedLevel(bounty) { return bounty <= 0 ? 0 : bounty < 75 ? 1 : bounty < 200 ? 2 : bounty < 500 ? 3 : bounty < 1200 ? 4 : 5; }
// Bounty fades while you lie low: a few % per real minute (plus 1 gold), so a small crime is forgotten in ~10-20 minutes.
function decayBounty(bounty, minutes) {
  let b = bounty;
  for (let i = 0; i < Math.floor(minutes) && b > 0; i++) b = Math.max(0, Math.floor(b * (1 - G.LAW.bountyDecayPerMin)) - G.LAW.bountyDecayFlat);
  return b;
}
// NPC merchants' price multiplier from your merchants standing, wanted level and town damage.
function priceMult(st, townDamaged) {
  const m = st.rep.merchants;
  const r = m >= 300 ? 0.9 : m >= 100 ? 0.95 : m <= -300 ? 1.5 : m <= -100 ? 1.2 : 1;
  return Math.round(r * (townDamaged ? G.TOWN_DAMAGE_PRICE : 1) * 100) / 100;
}
function sellMult(st) { const m = st.rep.merchants; return m >= 300 ? 1.1 : m >= 100 ? 1.05 : m <= -300 ? 0.6 : m <= -100 ? 0.8 : 1; }
// Who refuses you service.
function refuses(st, role) {
  const w = wantedLevel(st.bounty);
  if (role === 'shop' || role === 'craft') return st.rep.merchants <= -300 || w >= 3;
  if (role === 'bank' || role === 'property' || role === 'market') return w >= 3 || st.rep.townsfolk <= -400;
  if (role === 'quests') return st.rep.townsfolk <= -500;
  return false;
}
const guardsHostile = (st) => wantedLevel(st.bounty) >= 1 || st.rep.guards <= -400;
const banditsFriendly = (st) => st.rep.bandits >= 150 || st.karma <= -200;
function greeting(role, st) {
  const t = titleFor(st.karma).id, w = wantedLevel(st.bounty);
  if (w >= 3) return { shop: 'Get out of my shop before I call the guards!', quests: 'There are wanted posters of you all over the guild…', bank: 'Your account is frozen while the guards are after you.', property: 'I don\'t do business with criminals.', market: 'The market board is not for the likes of you.', bounty: 'You have some nerve showing your face here. Pay your fine or get out.', craft: 'Find another bench.' }[role] || '…';
  if (refuses(st, role)) return { shop: 'Your coin is no good here, thief.', quests: 'The guild has nothing for you.', bank: 'We don\'t serve your kind.', craft: 'Find another bench.' }[role] || 'Leave.';
  if (t === 'hero' || t === 'champion') return { shop: 'The hero of Lumina! For you, the friends-and-family price.', quests: 'Our champion returns! The town owes you.', bank: 'Always an honor, hero.', bounty: 'Captain\'s salute, hero. The bounty board is open to you.' }[role] || 'Welcome, hero!';
  if (t === 'outlaw' || t === 'villain' || t === 'shady') return { shop: '…I\'m watching your hands. Prices are higher for your sort.', quests: 'People have been talking about you. Behave.', bank: 'Keep it quick.', bounty: 'I\'ve got my eye on you.' }[role] || 'Hmph.';
  return null;
}

// ---------- witnesses: line of sight on the tile map ----------
function lineOfSight(map, x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0); const n = Math.max(1, Math.ceil(d / 0.25));
  const sx = Math.floor(x0), sy = Math.floor(y0), ex = Math.floor(x1), ey = Math.floor(y1);
  for (let i = 1; i < n; i++) {
    const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; const tx = Math.floor(x), ty = Math.floor(y);
    if ((tx === sx && ty === sy) || (tx === ex && ty === ey)) continue;
    if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || map.solid[ty * map.w + tx]) return false;
  }
  return true;
}
// observers: [{ id, kind: 'npc'|'guard'|'player', x, y }] (the criminal and the dead victim are left out by the caller)
function witnesses(map, at, observers) {
  return observers.filter((o) => {
    const r = o.kind === 'player' ? G.LAW.witnessPlayer : o.kind === 'guard' ? G.LAW.guardSight : G.LAW.witnessNpc;
    return Math.hypot(o.x - at.x, o.y - at.y) <= r && lineOfSight(map, o.x, o.y, at.x, at.y);
  });
}
function inPvpZone(zone, x, y) { return G.PVP_ZONES.some((z) => z.zone === zone && x >= z.x0 && x < z.x1 && y >= z.y0 && y < z.y1); }

// ---------- stealing ----------
const STEAL_BASE = { villager: 0.55, traveler: 0.5, stash: 0.6, bandit: 0.35, banditboss: 0.15, player: 0.3 };
function stealChance({ luck = 0, shadowTier = 0, origin = '' }, target) {
  const base = STEAL_BASE[target] ?? 0.3;
  const o = origin === 'orphan' ? 0.08 : origin === 'goblin' ? 0.05 : origin === 'noble' ? -0.05 : 0;
  return clamp(base + luck * 0.01 + shadowTier * 0.08 + o, 0.05, 0.9);
}
// PvP pickpocket: a small share of carried gold only (bank and property can never be stolen).
function pvpTheftAmount(gold) { return gold > 0 ? Math.max(1, Math.min(100, Math.floor(gold * 0.05))) : 0; }

// ---------- arrest ----------
// Caught: the fine comes out of carried gold; what you can't pay becomes jail time.
function arrest(gold, bounty) {
  const paid = Math.min(Math.max(0, gold), bounty); const unpaid = bounty - paid;
  const jailMs = Math.min(G.LAW.jailMaxMs, G.LAW.jailBaseMs + unpaid * G.LAW.jailMsPerGold);
  return { paid, unpaid, jailMs };
}

// ---------- event randomizer ----------
// Weighted pick for a zone, skipping events still on cooldown. Returns null when everything is cooling down.
function pickEvent(zone, lastFired, now, rand = Math.random) {
  const list = (G.EVENT_TABLE[zone] || []).filter((e) => !(lastFired[e.key] && now - lastFired[e.key] < e.cd));
  if (!list.length) return null;
  const total = list.reduce((s, e) => s + e.w, 0); let x = rand() * total;
  for (const e of list) { x -= e.w; if (x < 0) return e.key; }
  return list[list.length - 1].key;
}

// ---------- trading ----------
function cleanOffer(o) {
  const items = {};
  for (const [k, v] of Object.entries(o?.items || {})) { const n = Math.floor(Number(v)); if (G.ITEMS[k] && n > 0) items[k] = Math.min(n, G.STACK_MAX); }
  return { items, gold: clamp(Math.floor(Number(o?.gold) || 0), 0, G.TRADE.maxGold) };
}
function validateOffer(ch, offer) {
  const o = cleanOffer(offer);
  if (Object.keys(o.items).length > G.TRADE.maxItems) throw new Error(`Up to ${G.TRADE.maxItems} kinds of items per trade.`);
  for (const [k, n] of Object.entries(o.items)) {
    if (G.ITEMS[k].key) throw new Error(`${G.ITEMS[k].name} is bound to you and can't be traded.`);
    if ((ch.bag[k] || 0) < n) throw new Error(`Not enough ${G.ITEMS[k].name}.`);
  }
  if (o.gold > ch.gold) throw new Error('Not enough gold.');
  return o;
}
// Computes both sides after a trade without touching the live characters. Throws if either side can't hold the result.
function settleTrade(a, b, offerA, offerB) {
  const oa = validateOffer(a, offerA), ob = validateOffer(b, offerB);
  const bagA = { ...a.bag }, bagB = { ...b.bag };
  for (const [k, n] of Object.entries(oa.items)) { bagA[k] -= n; if (bagA[k] <= 0) delete bagA[k]; }
  for (const [k, n] of Object.entries(ob.items)) { bagB[k] -= n; if (bagB[k] <= 0) delete bagB[k]; }
  const add = (bag, items, who) => {
    for (const [k, n] of Object.entries(items)) {
      if (!(bag[k] > 0) && Object.values(bag).filter((v) => v > 0).length >= G.BAG_SLOTS) throw new Error(`${who}'s bag is full.`);
      if ((bag[k] || 0) + n > G.STACK_MAX) throw new Error(`${who} can't carry that many ${G.ITEMS[k].name}.`);
      bag[k] = (bag[k] || 0) + n;
    }
  };
  add(bagA, ob.items, a.name || 'A'); add(bagB, oa.items, b.name || 'B');
  return { a: { bag: bagA, gold: a.gold - oa.gold + ob.gold }, b: { bag: bagB, gold: b.gold - ob.gold + oa.gold }, oa, ob };
}

// ---------- upkeep / taxes ----------
// paidUntil: ms; returns 'ok' | 'overdue' | 'seize' and the whole in-game days overdue.
function dueStatus(paidUntil, now, seizeDays) {
  if (!paidUntil || now <= paidUntil) return { status: 'ok', daysOverdue: 0 };
  const d = Math.floor((now - paidUntil) / G.GAME_DAY_MS);
  return { status: (now - paidUntil) >= seizeDays * G.GAME_DAY_MS ? 'seize' : 'overdue', daysOverdue: d };
}
// Prepay days of upkeep/tax: from max(now, paidUntil), capped at maxDays ahead of now.
function prepay(paidUntil, now, days, perDay, maxDays) {
  const d = Math.floor(Number(days));
  if (!(d >= 1 && d <= maxDays)) throw new Error(`Pay 1-${maxDays} in-game days at a time.`);
  const from = Math.max(now, paidUntil || 0);
  const until = from + d * G.GAME_DAY_MS;
  if (until > now + maxDays * G.GAME_DAY_MS + 1000) throw new Error(`You can prepay at most ${maxDays} in-game days ahead.`);
  return { until, cost: d * perDay };
}
function cleanShopName(s) { const n = String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().replace(/\s+/g, ' '); return /^[\p{L}\p{N} _'&!.,-]{2,24}$/u.test(n) ? n : null; }

module.exports = { defaultStanding, normStanding, applyDeed, titleFor, wantedLevel, decayBounty, priceMult, sellMult, refuses, guardsHostile, banditsFriendly, greeting,
  lineOfSight, witnesses, inPvpZone, stealChance, pvpTheftAmount, arrest, pickEvent, cleanOffer, validateOffer, settleTrade, dueStatus, prepay, cleanShopName, REP_MIN, REP_MAX };
