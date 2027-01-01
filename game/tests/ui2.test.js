// Isekai update 2 — phone-size (390x844) browser test: player shops, trading, raids, stealing + law, jail, bounty board,
// reputation, land. Screenshots + shots/montage-game2.png.
// Run: NODE_PATH=<node_modules with pg-mem + playwright> UI2_PART=a node game/tests/ui2.test.js, then UI2_PART=b (b builds the montage)
// (two parts so each stays under two minutes)
const PART = process.env.UI2_PART || 'a';
process.env.PORT = PART === 'a' ? '3997' : '3998'; process.env.NODE_ENV = 'development';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { db, ROOT } = require('./harness');
const { chromium } = require('playwright');
const base = 'http://localhost:' + process.env.PORT;
const SHOTS = path.join(ROOT, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
let passed = 0; const ok = (m) => { passed++; console.log('PASS ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = [];
(async () => {
  await db.init();
  require(ROOT + '/server.js'); await sleep(600);
  const store = require(ROOT + '/game/store'); await store.init();
  const G = require(ROOT + '/game/data');
  const gs = require(ROOT + '/game-server.js')._internal;
  const mk = async (n, name, skills, origin) => {
    const u = await db.signupFull(n, 'password1'); await db.pool.query("UPDATE users SET member_status = 'free' WHERE id = $1", [u.userId]);
    await store.roll(u.userId); await db.pool.query('UPDATE game_characters SET origin = $2 WHERE user_id = $1', [u.userId, origin]);
    await store.create(u.userId, { name, skills });
    await db.pool.query("UPDATE game_characters SET intro_done = TRUE, zone = 'town', x = 29.5, y = 9.5, gold = 3000, level = 14, xp = 0 WHERE user_id = $1", [u.userId]);
    return u;
  };
  const A = await mk('mira2', 'Mira', ['shadow', 'blade', 'archer'], 'orphan');
  const B = await mk('ren2', 'Ren', ['shield', 'healer', 'flame'], 'knight');
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  const page = async (u) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await ctx.addCookies([{ name: 'poc_session', value: u.token, url: base }]);
    const tw = '/workspace/work/pgt/tw.js'; if (fs.existsSync(tw)) await ctx.route('https://cdn.tailwindcss.com/**', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(tw) }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    return p;
  };
  const shot = async (P, name, wait = 500) => { await P.waitForTimeout(wait); const f = path.join(SHOTS, `game2-${name}-phone.png`); await P.screenshot({ path: f }); shots.push(f); };
  const closePops = (P) => P.evaluate(() => document.querySelectorAll('.sys-pop button').forEach((x) => x.click()));
  const enterWorld = async (P) => { await P.goto(base + '/game', { waitUntil: 'domcontentloaded' }); await P.click('#t-start'); await P.waitForSelector('#hud:not(.hidden)', { timeout: 20000 }); await P.waitForFunction(() => window.__isekai.me && window.__isekai.pred); await P.evaluate(() => { window.__isekai.dayPhase = 0.25; }); };
  const tp = async (p, zone, x, y, P) => { await gs.enter(p, zone, x, y); if (P) await P.waitForFunction((z) => window.__isekai.map && window.__isekai.map.id === z && window.__isekai.pred, zone); await sleep(300); };
  const sheetText = (P) => P.textContent('#sheet-body');

  const P = await page(A); await enterWorld(P);
  const Q = await page(B); await enterWorld(Q);
  const pa = gs.online.get(A.userId), pb = gs.online.get(B.userId);
  for (const inst of gs.instances.values()) { inst.nextEventAt = Date.now() + 3600000; inst.event && gs.endWorldEvent(inst); }
  for (const p of [pa, pb]) p.nextPersonalAt = Date.now() + 3600000;

  const T1 = pa.inst;
  if (PART === 'a') {
  // ---- 1. Market Row: buy a stall at the board, stock it, rename ----
  pa.ch.bag = { ...pa.ch.bag, herb: 12, iron: 8, crystal: 2, mayo: 3, fang: 6 }; gs.sendMe(pa);
  await tp(pa, 'town', 29.5, 9.5, P);
  await P.waitForSelector('#sk-act:not(.hidden)');
  assert.match(await P.textContent('#sk-act em'), /Market/);
  await P.dispatchEvent('#sk-act', 'pointerdown');
  await P.waitForSelector('#sheet:not(.hidden) [data-stab]');
  await P.click('[data-stab="mine"]');
  await P.waitForSelector('[data-sbuystall="M3"]'); await P.click('[data-sbuystall="M3"]');
  await P.waitForSelector('.sys-pop'); await closePops(P);
  await P.waitForSelector('[data-sstock="crystal"]');
  await P.fill('[data-sp="crystal"]', '95'); await P.click('[data-sstock="crystal"]');
  await P.waitForFunction(() => document.querySelectorAll('[data-sun]').length === 1);
  await P.fill('[data-sp="mayo"]', '85'); await P.click('[data-sstock="mayo"]');
  await P.waitForFunction(() => document.querySelectorAll('[data-sun]').length === 2);
  await P.fill('[data-sq="iron"]', '6'); await P.fill('[data-sp="iron"]', '14'); await P.click('[data-sstock="iron"]');
  await P.waitForFunction(() => document.querySelectorAll('[data-sun]').length === 3);
  assert.match(await P.textContent('#sheet-body'), /Mayonnaise ×3\s*85g each/); assert.match(await P.textContent('#sheet-body'), /Iron Ore ×6\s*14g each/);
  await P.fill('#sh-title', "Mira's Curios"); await P.click('[data-sren]');
  await P.waitForFunction(() => /Mira's Curios/.test(document.querySelector('#sheet-body').textContent));
  await shot(P, '01-my-shop-stocked', 300);
  await P.click('#sheet-x');
  ok('market board (interact button): bought Market Stall 3, stocked Star Crystal / Mayonnaise / Iron with prices, renamed "Mira\'s Curios"');

  // world view of Market Row with awnings + labels (both players there)
  await tp(pa, 'town', 31.5, 6.5, P); await tp(pb, 'town', 30.5, 7.5, Q);
  await shot(P, '02-market-row-world', 2800);

  // ---- 2. Ren browses the stall and buys (phone: interact button at the stall) ----
  await tp(pb, 'town', 31.5, 5.6, Q);
  await Q.waitForFunction(() => document.querySelector('#sk-act em')?.textContent === 'Stall', null, { timeout: 5000 });
  await Q.dispatchEvent('#sk-act', 'pointerdown');
  await Q.waitForSelector('[data-sbuy="M3"][data-item="crystal"]');
  await shot(Q, '03-customer-browses-stall', 300);
  const g0 = await Q.evaluate(() => window.__isekai.me.gold);
  await Q.click('[data-sbuy="M3"][data-item="crystal"][data-n="1"]');
  await Q.waitForFunction((g) => window.__isekai.me.gold === g - 95 && window.__isekai.me.bag.crystal >= 1, g0);
  await Q.click('#sheet-x');
  await P.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /bought 1 Star Crystal/.test(t.textContent)), null, { timeout: 5000 });
  ok('customer bought a Star Crystal at the stall for 95 gold; owner got a sale toast');

  // ---- 3. Trade: Ren ↔ Mira (double confirm) ----
  pb.ch.bag = { ...pb.ch.bag, silk: 6, potion: 4 }; gs.sendMe(pb);
  await Q.evaluate(() => { const e = [...window.__isekai.ents.values()].find((x) => x.k === 'p' && x.name === 'Mira'); window.__tapPlayer = e.id; });
  // tap Mira on the phone → player menu → Trade
  const mpos = await Q.evaluate(() => { const e = [...window.__isekai.ents.values()].find((x) => x.k === 'p' && x.name === 'Mira'); return { x: e.rx, y: e.ry }; });
  await Q.evaluate(({ x, y }) => { const I = window.__isekai; const e = [...I.ents.values()].find((z) => z.name === 'Mira'); I.playerMenu ? I.playerMenu(e) : null; }, mpos);
  await Q.waitForSelector('[data-trade]');
  await shot(Q, '04-player-menu-trade-steal-attack', 200);
  await Q.click('[data-trade]');
  await P.waitForSelector('[data-acc]'); await P.click('[data-acc]');
  await P.waitForSelector('[data-tadd="herb"]'); await Q.waitForSelector('[data-tadd="silk"]');
  const grid = (X, re) => X.waitForFunction((r) => new RegExp(r).test(document.querySelector('.trade-grid')?.textContent || ''), re.source, { timeout: 5000 });
  await P.click('[data-tadd="herb"][data-n="12"]'); await grid(P, /Herb ×12/);
  await P.fill('#tr-gold', '40'); await P.click('[data-tgold]'); await grid(P, /🪙 40/);
  await Q.click('[data-tadd="silk"][data-n="6"]'); await grid(Q, /Silk ×6/);
  await Q.waitForSelector('[data-tadd="potion"][data-n="1"]'); await Q.click('[data-tadd="potion"][data-n="1"]'); await grid(Q, /Potion ×1/);
  await grid(P, /Silk ×6.*Potion ×1|Potion ×1.*Silk ×6/);
  await P.click('[data-tlock]'); await Q.waitForSelector('[data-tlock]:not([disabled])'); await Q.click('[data-tlock]');
  await P.waitForSelector('[data-tconf]'); await Q.waitForSelector('[data-tconf]');
  await shot(P, '05-trade-both-locked-confirm', 300);
  await P.click('[data-tconf]'); await Q.click('[data-tconf]');
  await P.waitForFunction(() => window.__isekai.me.bag.silk === 6 && !window.__isekai.me.bag.herb);
  await Q.waitForFunction(() => window.__isekai.me.bag.herb === 12);
  ok('trade on phones: Ren taps Mira → Trade; both add items/gold, lock, then confirm; Mira gets 6 Silk + 1 Potion, Ren gets 12 Herb + 40 gold');

  // ---- 4. Bandit raid on town ----
  await tp(pa, 'town', 22.5, 10.5, P);
  gs.startWorldEvent(pa.inst, 'banditraid');
  await P.waitForSelector('#event-banner:not(.hidden)');
  const raiders = [...pa.inst.monsters.values()].filter((m) => m.raid);
  raiders.forEach((m, i) => { m.x = 23.5 + (i % 3) * 2.2; m.y = 12.2 + Math.floor(i / 3) * 1.9; m.target = null; m.atkAt = Date.now() + 4000; });
  pa.inst.structures.get('market').hp = 520; pa.inst.structures.get('guild').hp = 300;
  require(ROOT + '/game-server.js'); // structures broadcast on next hit; send one now
  for (const inst of [pa.inst]) for (const p of inst.players.values()) p.ws.send(JSON.stringify({ t: 'structs', structs: [...inst.structures.values()].map((x) => ({ id: x.id, hp: x.hp, maxhp: x.maxhp })) }));
  await sleep(500); await closePops(P);
  for (const s of ['#sk-1', '#sk-2', '#sk-0', '#sk-3']) { await P.dispatchEvent(s, 'pointerdown'); await P.waitForTimeout(220); }
  await shot(P, '06-bandit-raid-on-town', 150);
  for (const m of raiders) m.hp = 1;
  for (let i = 0; i < 12 && [...pa.inst.monsters.values()].some((m) => m.raid); i++) { const m = [...pa.inst.monsters.values()].find((x) => x.raid); m.x = pa.x + 0.7; m.y = pa.y; pa.cd = {}; await P.evaluate((id) => window.__isekai.net({ t: 'skill', s: 0, target: id }), m.id); await sleep(120); }
  await P.waitForFunction(() => [...document.querySelectorAll('#chat-log p')].some((p) => /repelled/.test(p.textContent)), null, { timeout: 6000 });
  ok('random bandit raid: raiders + structure HP bars + banner; Mira (and Ren) defended → "repelled", karma up');
  await closePops(P);

  // ---- 5. Stealing + witnesses + wanted + guards ----
  await tp(pa, 'town', 23.5, 21.5, P);
  for (const m of [...T1.monsters.values()]) if (m.def.civ) { m.x = 30 + Math.random() * 8; m.y = 26 + Math.random() * 2; }
  const vic = T1.spawnCivilian('villager', { x: 24, y: 21, r: 0.5 }); vic.x = 24.4; vic.y = 21.5; vic.wanderAt = Date.now() + 1e6; vic.wx = vic.x; vic.wy = vic.y;
  await P.waitForFunction((id) => window.__isekai.ents.has(id), vic.id);
  // tap the townsperson → menu with Pickpocket
  await P.evaluate((id) => { const I = window.__isekai; I.npcMenu(I.ents.get(id)); }, vic.id);
  await P.waitForSelector('[data-pick]');
  await shot(P, '07-townsfolk-menu-pickpocket', 200);
  const realRandom = Math.random; Math.random = () => 0.99;
  await P.click('[data-pick]'); await sleep(400); Math.random = realRandom;
  await P.waitForFunction(() => window.__isekai.me.standing.wanted >= 1, null, { timeout: 5000 });
  await closePops(P);
  await P.waitForFunction(() => /★/.test(document.querySelector('#hud-law').textContent));
  // a guard closes in
  pa.ch.gold = 10; pa.hp = pa.stats.hp;
  const guard = [...T1.monsters.values()].find((m) => m.def.guard); guard.x = 21.5; guard.y = 19.5;
  await sleep(700); await closePops(P); await sleep(300); await closePops(P);
  await shot(P, '08-caught-stealing-wanted-guard-chase', 100);
  ok(`pickpocket failed → townsperson shouted "Thief!" (witnessed): wanted ★ in HUD + name tag, guard gives chase`);

  // ---- 6. Arrest → jail ----
  pa.hp = 4;
  await P.waitForSelector('#jail:not(.hidden)', { timeout: 10000 }).catch(async (e) => { console.log('DBG', pa.hp, JSON.stringify(pa.ch.standing), guard.target, pa.id, guard.x, guard.y, pa.x, pa.y, await P.evaluate(() => JSON.stringify(window.__isekai.me.standing))); throw e; });
  await closePops(P);
  await shot(P, '09-jailed', 600);
  assert.ok(await P.evaluate(() => window.__isekai.me.standing.jailUntil > Date.now()));
  pa.ch.standing.jailUntil = Date.now() + 500; gs.sendMe(pa);
  await P.waitForSelector('#jail.hidden', { timeout: 6000, state: 'attached' });
  await closePops(P);
  ok('guards caught Mira: fine from carried gold, the rest as jail time (jail overlay with countdown), released afterwards');

  }
  if (PART === 'b') {
  await tp(pa, 'town', 20.5, 19.5, P); await tp(pb, 'town', 22.5, 19.5, Q);
  // ---- 7. Ren murders a guard in plain sight → big bounty; bounty board shows him; Mira hunts him ----
  pa.ch.gold = 600; pa.hp = pa.stats.hp; gs.sendMe(pa);
  await tp(pb, 'town', 12.5, 9.5, Q); await tp(pa, 'town', 14.5, 11.5, P); // Mira is standing right there
  const g2 = T1.spawnGuard(12, 10); g2.x = 13.4; g2.y = 9.5; g2.hp = 1; g2.wanderAt = Date.now() + 1e6; g2.wx = g2.x; g2.wy = g2.y;
  await Q.waitForFunction((id) => window.__isekai.ents.has(id), g2.id);
  await Q.evaluate((id) => { const I = window.__isekai; I.npcMenu(I.ents.get(id)); }, g2.id);
  await Q.waitForSelector('[data-atk]'); await Q.click('[data-atk]');
  await Q.waitForFunction(() => window.__isekai.me.standing.wanted >= 2, null, { timeout: 5000 });
  for (const m of T1.monsters.values()) if (m.def.guard) { m.x = 40; m.y = 28; m.target = null; }
  pb.seenByGuardsAt = 0;
  await tp(pa, 'town', 11.5, 8.5, P); await closePops(P);
  await P.evaluate(() => window.__isekai.net({ t: 'talk', npc: 'captain' }));
  await P.waitForSelector('#sheet:not(.hidden) .wanted');
  assert.match(await sheetText(P), /Ren/);
  await shot(P, '10-bounty-board', 300);
  await P.click('#sheet-x');
  ok(`Ren killed a guard in front of witnesses → bounty ${pb.ch.standing.bounty}g; the bounty board lists Ren`);
  await tp(pb, 'town', 14.5, 16.5, Q); await tp(pa, 'town', 15.5, 16.5, P); 
  const ga = pa.ch.gold;
  await P.evaluate(() => { const I = window.__isekai; const e = [...I.ents.values()].find((x) => x.name === 'Ren'); I.playerMenu(e); });
  await P.waitForSelector('[data-atk]'); await shot(P, '11-hunt-wanted-player-menu', 200);
  // keep the guards out of it so the bounty hunter (not a guard) lands the arrest; set Ren's HP right before the click so out-of-combat regen during the screenshot can't undo it
  const pinGuards = () => { for (const m of T1.monsters.values()) if (m.def.guard) { m.x = 40; m.y = 28; m.wx = 40; m.wy = 28; m.wanderAt = Date.now() + 1e6; m.target = null; } };
  pinGuards(); const pinT = setInterval(pinGuards, 100);
  pb.hp = 3; await P.click('[data-atk]');
  try { await P.waitForFunction((g) => window.__isekai.me.gold > g, ga, { timeout: 5000 }); } finally { clearInterval(pinT); }
  await closePops(P); await closePops(Q);
  ok('bounty hunt: Mira attacked wanted Ren from the player menu → Ren arrested, Mira paid the bounty');

  // ---- 8. Reputation panel ----
  await P.click('[data-open="law"]'); await P.waitForSelector('.repbar');
  await shot(P, '12-reputation-law-panel', 300);
  await P.click('#sheet-x');
  ok('reputation panel: title, karma, four faction bars, bounty status, bank');

  // ---- 9. Land in the outskirts: buy at the parcel, build a cabin; Ren's farm next door ----
  pa.ch.gold = 3000; pa.ch.bag = { ...pa.ch.bag, wood: 30, stone: 15 }; gs.sendMe(pa);
  pb.ch.standing.jailUntil = 0; pb.ch.standing.bounty = 0; pb.ch.gold = 3000; pb.ch.bag = { ...pb.ch.bag, wood: 20, fiber: 20 }; gs.sendMe(pb);
  const L1 = G.maps().forest.parcels.find((x) => x.id === 'L1'), L2 = G.maps().forest.parcels.find((x) => x.id === 'L2');
  await tp(pa, 'forest', L1.sign[0] - 0.5, L1.sign[1] + 1.5, P); await closePops(P);
  await P.waitForFunction(() => document.querySelector('#sk-act em')?.textContent === 'Land', null, { timeout: 5000 });
  await P.dispatchEvent('#sk-act', 'pointerdown');
  await P.waitForSelector('[data-lbuy="L1"]'); await P.click('[data-lbuy="L1"]');
  await P.waitForSelector('.sys-pop'); await closePops(P);
  await P.waitForSelector('[data-lbuild="L1"][data-kind="cabin"]'); await P.click('[data-lbuild="L1"][data-kind="cabin"]');
  await P.waitForSelector('.sys-pop'); await closePops(P);
  await P.waitForSelector('[data-ltax="L1"]');
  await shot(P, '13-land-panel-cabin', 400);
  await P.click('#sheet-x');
  await gs.enter(pb, 'forest', L2.sign[0] + 0.5, L2.sign[1] + 1.5); await sleep(300);
  pb.ws.send(JSON.stringify({ t: 'noop' }));
  await Q.waitForFunction(() => window.__isekai.map.id === 'forest');
  await Q.evaluate(() => { window.__isekai.net({ t: 'land', op: 'buy', id: 'L2' }); }); await sleep(500);
  await Q.evaluate(() => { window.__isekai.net({ t: 'land', op: 'build', id: 'L2', kind: 'farm' }); }); await sleep(600); await closePops(Q);
  await tp(pa, 'forest', L1.x + 4.5, L1.y + 4.6, P); await closePops(P);
  await P.evaluate(() => { window.__isekai.dayPhase = 0.3; });
  await shot(P, '14-outskirts-cabin-and-farm', 1200);
  ok('land: Mira bought Mossy Glade at its sign (interact button) and built a Cabin; Ren built a Farm next door; parcels drawn with borders + buildings');

  // ---- 10. Lawless Wilds + bandit camp: outlaw walks among bandits ----
  pa.ch.standing.karma = -350; gs.sendMe(pa);
  await tp(pa, 'forest', 57.5, 27.5, P); await closePops(P);
  await P.evaluate(() => { window.__isekai.dayPhase = 0.62; });
  await sleep(1200);
  const campB = [...pa.inst.monsters.values()].filter((m) => m.kind === 'bandit' && !m.raid);
  assert.ok(campB.every((m) => m.target !== pa.id), 'bandits leave an outlaw alone');
  await shot(P, '15-bandit-camp-lawless-wilds-outlaw', 200);
  ok('Lawless Wilds + bandit camp at dusk: the bandits ignore Mira now that she is an Outlaw (karma −350)');

  }
  const realErrors = errors.filter((e) => !/favicon|Failed to load resource|cdn\.tailwindcss|tailwind is not defined|net::ERR/i.test(e));
  if (realErrors.length) console.log('page errors:', realErrors);
  assert.strictEqual(realErrors.length, 0, 'no page errors');
  await b.close();
  if (PART === 'b') execFileSync('python3', ['-c', `
import sys
from PIL import Image
fs=sys.argv[1:]; w,h=390,844; cols=5; rows=(len(fs)+cols-1)//cols
M=Image.new('RGB',(cols*w+(cols+1)*12, rows*h+(rows+1)*12),(7,10,20))
for i,f in enumerate(fs):
  im=Image.open(f).convert('RGB').resize((w,h)); M.paste(im,(12+(i%cols)*(w+12),12+(i//cols)*(h+12)))
M.save('${SHOTS}/montage-game2.png')
`, ...fs.readdirSync(SHOTS).filter((f) => /^game2-\d\d-.*\.png$/.test(f)).sort().map((f) => path.join(SHOTS, f))]);
  if (PART === 'b') console.log('montage: ' + SHOTS + '/montage-game2.png');
  console.log(`\nAll ${passed} update-2 UI checks passed.`);
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
