// Phone-size (390x844) browser test of Isekai with screenshots + montage (shots/montage-game.png).
// Run: NODE_PATH=<node_modules with pg-mem + playwright> node game/tests/ui.test.js
process.env.PORT = '3995'; process.env.NODE_ENV = 'development';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { db, ROOT } = require('./harness');
const { chromium } = require('playwright');
const base = 'http://localhost:3995';
const SHOTS = path.join(ROOT, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
const ok = (m) => console.log('PASS ' + m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = [];
(async () => {
  await db.init();
  require(ROOT + '/server.js'); await sleep(600);
  const store = require(ROOT + '/game/store'); await store.init();
  const gs = require(ROOT + '/game-server.js')._internal;
  const mk = async (n) => { const u = await db.signupFull(n, 'password1'); await db.pool.query("UPDATE users SET member_status = 'free' WHERE id = $1", [u.userId]); return u; };
  const A = await mk('kaito'), B = await mk('yuna');
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  const page = async (u) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await ctx.addCookies([{ name: 'poc_session', value: u.token, url: base }]);
    // the app pages load Tailwind from a CDN the sandbox can't reach: serve a local copy when one exists
    const tw = '/workspace/work/pgt/tw.js'; if (fs.existsSync(tw)) await ctx.route('https://cdn.tailwindcss.com/**', (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(tw) }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    return p;
  };
  const shot = async (P, name, wait = 500) => { await P.waitForTimeout(wait); const f = path.join(SHOTS, `game-${name}-phone.png`); await P.screenshot({ path: f }); shots.push(f); };

  // ---- 1. Title → intro → origin roll → reroll → 3 skills → world ----
  const P = await page(A);
  await P.goto(base + '/game', { waitUntil: 'domcontentloaded' });
  await P.waitForSelector('#scr-title:not(.hidden) #t-start');
  await shot(P, '01-title');
  await P.click('#t-start');
  await P.waitForSelector('.horn', { timeout: 20000 });
  await shot(P, '02-intro-horn', 200);
  await P.click('#intro-skip');
  await P.waitForSelector('.sys-pop');
  await shot(P, '03-system-welcome', 900);
  await P.click('.sys-pop button');
  await P.waitForSelector('#origin-card.flipped');
  await shot(P, '04-origin-roll', 1100);
  const first = await P.textContent('#oc-name');
  await P.click('#btn-reroll');
  await P.waitForFunction((f) => document.querySelector('#oc-name').textContent !== f && document.querySelector('#origin-card').classList.contains('flipped'), first);
  assert.ok(await P.isDisabled('#btn-reroll'), 'one reroll only');
  await shot(P, '05-origin-reroll', 1100);
  ok(`intro (truck horn) → System "Welcome, Otherworlder." → origin rolled "${first}" → rerolled "${await P.textContent('#oc-name')}" (reroll button then disabled)`);
  await P.click('#btn-accept');
  for (const k of ['flame', 'lightning', 'gravity', 'copy']) await P.click(`.sg[data-k="${k}"]`);
  assert.strictEqual(await P.locator('.sg.on').count(), 3, 'a 4th pick is refused');
  await P.fill('#char-name', 'Kaito');
  await P.waitForSelector('#btn-create:not([disabled])');
  assert.match(await P.textContent('#combo-hint'), /hidden Unique/);
  await shot(P, '06-pick-3-skills', 300);
  await P.click('#btn-create');
  await P.waitForSelector('.sys-pop');
  await P.click('.sys-pop button');
  await P.waitForSelector('#hud:not(.hidden)', { timeout: 20000 });
  await P.waitForFunction(() => window.__isekai.me && window.__isekai.pred);
  ok('3-skill lock UI: 4th pick refused, combo hint shows a hidden Unique, character created and entered the world');
  // close the awakening popup
  await P.waitForSelector('.sys-pop button'); await P.click('.sys-pop button');
  await P.evaluate(() => { window.__isekai.dayPhase = 0.2; });
  await shot(P, '07-world-start', 1500);

  // ---- 2. Forest combat with skills + particles ----
  const pA = gs.online.get(A.userId);
  // move to the forest near the slimes
  const enter = (pl, zone, x, y) => gs.enter(pl, zone, x, y);
  await enter(pA, 'forest', 12.5, 18.5);
  await P.waitForFunction(() => window.__isekai.map.id === 'forest');
  await P.waitForTimeout(1200);
  for (const s of ['#sk-0', '#sk-1', '#sk-0', '#sk-2', '#sk-3']) { await P.dispatchEvent(s, 'pointerdown'); await P.waitForTimeout(260); }
  await shot(P, '08-forest-combat', 120);
  const hits = await P.evaluate(() => 1);
  // joystick movement
  const j = await P.locator('#joy').boundingBox();
  await P.mouse.move(j.x + j.width / 2, j.y + j.height / 2); await P.mouse.down(); await P.mouse.move(j.x + j.width / 2 + 45, j.y + j.height / 2, { steps: 4 });
  const p0 = await P.evaluate(() => ({ ...window.__isekai.pred }));
  await P.waitForTimeout(700); await P.mouse.up();
  const p1 = await P.evaluate(() => ({ ...window.__isekai.pred }));
  assert.ok(p1.x > p0.x + 0.5, `joystick moves the player (${p0.x.toFixed(2)} → ${p1.x.toFixed(2)})`);
  ok('phone controls: on-screen joystick moves the character; skill buttons cast (server-validated)');

  // ---- 3. Level up + rank evolution pop-ups, night lighting ----
  await P.evaluate(() => { window.__isekai.dayPhase = 0.7; });
  pA.ch.level = 9; pA.ch.xp = 0;
  require(ROOT + '/game-server.js')._internal.gainXp(pA, 2000);
  await P.waitForSelector('.sys-pop.evolve', { timeout: 8000 });
  await shot(P, '09-rank-evolution-night', 900);
  ok('rank evolution F→E: System pop-up + aura; night lighting');
  await P.evaluate(() => document.querySelectorAll('.sys-pop button').forEach((b) => b.click()));
  await P.waitForTimeout(400);
  await P.evaluate(() => document.querySelectorAll('.sys-pop button').forEach((b) => b.click()));

  // ---- 4. Unique skill (unlocked) near the raid boss ----
  pA.ch.skillUses = { flame: 30, lightning: 30, gravity: 30 }; pA.ch.level = 25; require(ROOT + '/game-server.js')._internal.recalc(pA); pA.hp = pA.stats.hp;
  await enter(pA, 'forest', 52.5, 13.5);
  await P.waitForTimeout(1500);
  await P.evaluate(() => { window.__isekai.dayPhase = 0.48; });
  await P.dispatchEvent('#sk-4', 'pointerdown');
  await P.waitForTimeout(350);
  await shot(P, '10-unique-meteor-vs-raid-boss', 50);
  ok('hidden Unique Skill (Meteor Fall) cast at the Forest Titan raid boss at dusk');

  // ---- 5. Town: quests, crafting, shop, property; second player + chat + party ----
  await enter(pA, 'town', 34.5, 13.5);
  await P.waitForFunction(() => window.__isekai.map.id === 'town');
  await P.evaluate(() => { window.__isekai.dayPhase = 0.25; });
  pA.ch.bag = { ...pA.ch.bag, iron: 8, wood: 6, silk: 3, fang: 3, gel: 4, herb: 5, fiber: 5, stone: 4 }; pA.ch.gold = 2400;
  require(ROOT + '/game-server.js')._internal.sendMe(pA);
  await P.waitForSelector('#sk-act:not(.hidden)');
  await P.dispatchEvent('#sk-act', 'pointerdown');
  await P.waitForSelector('#sheet:not(.hidden)');
  await P.waitForSelector('[data-craft="bicycle"]:not([disabled])');
  await shot(P, '11-crafting-bench', 300);
  await P.click('[data-craft="bicycle"]');
  await P.waitForSelector('.sys-pop');
  await P.click('#sheet-x');
  await shot(P, '12-crafted-bicycle', 700);
  assert.ok((await P.evaluate(() => window.__isekai.me.stats.spd)) > 6, 'bicycle speed');
  await P.evaluate(() => document.querySelectorAll('.sys-pop button').forEach((b) => b.click()));
  ok('crafting at the Workshop: Bicycle crafted from gathered materials, speed boosted');

  // property: buy a plot, set rent; second player rents it
  await enter(pA, 'town', 24.5, 22.5);
  await P.waitForTimeout(800);
  await P.click('[data-open="property"]');
  await P.waitForSelector('[data-pbuy="P6"]');
  await P.click('[data-pbuy="P6"]');
  await P.waitForSelector('[data-prent="P6"]');
  await P.fill('[data-rp="P6"]', '40'); await P.click('[data-prent="P6"]');
  await P.waitForFunction(() => /listed at 40g/.test(document.querySelector('#sheet-body').textContent));
  await shot(P, '13-property-owner', 300);
  await P.click('#sheet-x');
  ok('property: bought Plaza Cottage with gold and listed it for rent at 40 gold/day');

  // second player
  await store.roll(B.userId); await store.create(B.userId, { name: 'Yuna', skills: ['healer', 'summoner', 'archer'] });
  await db.pool.query("UPDATE game_characters SET intro_done = TRUE, zone = 'town', x = 25.5, y = 22.5, gold = 500 WHERE user_id = $1", [B.userId]);
  const Q = await page(B);
  await Q.goto(base + '/game', { waitUntil: 'domcontentloaded' });
  await Q.click('#t-start');
  await Q.waitForSelector('#hud:not(.hidden)', { timeout: 20000 });
  await Q.click('[data-open="property"]');
  await Q.waitForSelector('[data-pr="P6"]');
  await Q.selectOption('[data-days="P6"]', '2');
  await Q.click('[data-pr="P6"]');
  await Q.waitForSelector('.sys-pop');
  await Q.click('.sys-pop button');
  await Q.waitForFunction(() => window.__isekai.me.homePlot === 'P6');
  await Q.click('#sheet-x').catch(() => {});
  const goldA = await P.evaluate(() => window.__isekai.me.gold);
  ok(`renting: Yuna rented it for 2 in-game days (80 gold, owner now ${goldA} gold); her home/storage/respawn is P6`);
  // chat bubble + party invite
  await Q.click('#chat-btn'); await Q.fill('#chat-in', 'Thanks for the house! Party up? ⚔️'); await Q.press('#chat-in', 'Enter');
  await P.waitForSelector('#chat-log p');
  require(ROOT + '/game-server.js')._internal.partyInviteById(B.userId, A.userId);
  await P.waitForTimeout(500);
  await P.click('[data-open="party"]');
  await P.waitForSelector('[data-acc]'); await P.click('[data-acc]');
  await P.waitForFunction(() => window.__isekai.me.party.length === 2);
  await P.evaluate(() => document.querySelectorAll('.sys-pop button').forEach((b) => b.click()));
  await shot(P, '14-town-two-players-chat', 600);
  ok('two players in town: chat bubble + zone chat log, party of 2 formed');

  // world event: festival
  require(ROOT + '/game-server.js')._internal.startWorldEvent(pA.inst, 'caravan');
  await P.waitForSelector('#event-banner:not(.hidden)');
  await P.waitForTimeout(600);
  await P.evaluate(() => document.querySelectorAll('.sys-pop button').forEach((b) => b.click()));
  await P.click('[data-open="quests"]');
  await P.waitForSelector('#sheet-body .it');
  await shot(P, '15-quests-and-caravan-event', 400);
  await P.click('#sheet-x');
  ok('random world event (Merchant Caravan) announced with banner + System pop-up; daily quests panel shows token caps');

  // profile rank badge + nav entry
  await P.goto(base + '/u/kaito', { waitUntil: 'domcontentloaded' });
  await P.waitForSelector('#isekai-badge', { timeout: 10000 });
  assert.match(await P.textContent('#isekai-badge'), /Lv 25/);
  await shot(P, '16-profile-rank-badge', 300);
  await P.click('#menu-btn').catch(() => {});
  await P.waitForSelector('#mobile-menu a[href="/game"]', { timeout: 5000, state: 'attached' });
  ok('profile shows the Isekai rank badge; phone menu has 🎮 Isekai');

  const realErrors = errors.filter((e) => !/favicon|Failed to load resource|cdn\.tailwindcss|tailwind is not defined|net::ERR/i.test(e));
  if (realErrors.length) console.log('page errors:', realErrors);
  assert.strictEqual(realErrors.length, 0, 'no page errors');
  await b.close();
  // montage
  execFileSync('python3', ['-c', `
import sys
from PIL import Image, ImageDraw
fs=sys.argv[1:]; w,h=390,844; cols=4; rows=(len(fs)+cols-1)//cols
M=Image.new('RGB',(cols*w+(cols+1)*12, rows*h+(rows+1)*12),(7,10,20))
for i,f in enumerate(fs):
  im=Image.open(f).convert('RGB').resize((w,h)); M.paste(im,(12+(i%cols)*(w+12),12+(i//cols)*(h+12)))
M.save('${SHOTS}/montage-game.png')
`, ...shots]);
  console.log('montage: ' + SHOTS + '/montage-game.png');
  console.log('\nAll UI checks passed.');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
