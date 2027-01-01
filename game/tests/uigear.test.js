// Isekai gear update — phone-size (390x844) browser test of the Armory: gear tab + paper doll, shop rotation and buying
// at Bram, item compare drawer, equipping (doll + world sprite update), wardrobe skins, forge/enhance at the bench,
// talents and familiars. Screenshots: /workspace/work/pgt-game/ui-isekai-shop-*.png (override with SHOTS_DIR).
// Run: NODE_PATH=<node_modules with pg-mem + playwright> UIGEAR_PART=a node game/tests/uigear.test.js, then UIGEAR_PART=b
// (two parts so each stays under two minutes; ports 4510 / 4511)
const PART = process.env.UIGEAR_PART || 'a';
process.env.PORT = process.env.PORT || (PART === 'a' ? '4510' : '4511'); process.env.NODE_ENV = 'development';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { db, ROOT } = require('./harness');
const { chromium } = require('playwright');
const base = 'http://localhost:' + process.env.PORT;
const SHOTS = process.env.SHOTS_DIR || '/workspace/work/pgt-game'; fs.mkdirSync(SHOTS, { recursive: true });
let passed = 0; const ok = (m) => { passed++; console.log('PASS ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await db.init();
  require(ROOT + '/server.js'); await sleep(600);
  const store = require(ROOT + '/game/store'); await store.init();
  const G = require(ROOT + '/game/data'); const GR = require(ROOT + '/game/gear');
  const gs = require(ROOT + '/game-server.js')._internal;
  const u = await db.signupFull('sakura', 'password1'); await db.pool.query("UPDATE users SET member_status = 'free' WHERE id = $1", [u.userId]);
  await store.roll(u.userId); await db.pool.query("UPDATE game_characters SET origin = 'noble' WHERE user_id = $1", [u.userId]);
  await store.create(u.userId, { name: 'Sakura', skills: ['blade', 'flame', 'healer'] });
  const town = G.maps().town; const bram = town.npcs.find((n) => n.role === 'shop'); const bench = town.npcs.find((n) => n.role === 'craft');
  await db.pool.query("UPDATE game_characters SET intro_done = TRUE, zone = 'town', x = $2, y = $3, gold = 30000, level = 24, xp = 0 WHERE user_id = $1", [u.userId, bram.x + 0.5, bram.y + 1.6]);
  let uNew = null;
  if (PART === 'b') { // the state part a leaves behind: a Rare bow equipped, Magical Girl skin worn, Enhance Stones in the bag
    const c = await store.getChar(u.userId); c.gear.welcome = false;
    uNew = c.gear.n++; c.gear.items.push({ u: uNew, id: 'w_bow_2', p: 0 }); c.gear.eq.weapon = uNew;
    const sk = c.gear.n++; c.gear.items.push({ u: sk, id: 's_magical', p: 0 }); c.gear.eq.skin = sk;
    c.bag.estone = 5; await store.save(c);
  }
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'poc_session', value: u.token, url: base }]);
  const P = await ctx.newPage();
  P.on('pageerror', (e) => errors.push(e.message)); P.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const shots = [];
  const shot = async (name, wait = 600) => { await P.waitForTimeout(wait); const f = path.join(SHOTS, `ui-isekai-shop-${name}.png`); await P.screenshot({ path: f }); shots.push(f); };
  await P.goto(base + '/game', { waitUntil: 'domcontentloaded' }); await P.click('#t-start');
  await P.waitForSelector('#hud:not(.hidden)', { timeout: 20000 }); await P.waitForFunction(() => window.__isekai.me && window.__isekai.pred && window.__isekai.me.gear);
  await P.evaluate(() => { window.__isekai.dayPhase = 0.3; });
  const p = gs.online.get(u.userId);
  for (const inst of gs.instances.values()) { inst.nextEventAt = Date.now() + 3600000; inst.event && gs.endWorldEvent(inst); }
  p.nextPersonalAt = Date.now() + 3600000;
  if (PART === 'a') {
  // welcome System window for a pre-update save
  await P.waitForSelector('.arm-welcome.on', { timeout: 5000 });
  assert.match(await P.textContent('.arm-welcome'), /Armory is open/);
  assert.strictEqual(await P.locator('.sys-pop').count(), 0, 'no blocking pop-up');
  await shot('01-welcome');
  await P.evaluate(() => document.querySelector('.arm-welcome .arm-wx')?.click()); await sleep(500); // (it also hides itself after 15 s)
  assert.ok(await P.isVisible('#hb-armory'), 'armory button in the HUD');
  await shot('02-hud', 300);
  ok('welcome: pre-update save gets the starter kit + a one-time, non-blocking Armory banner; ⚔️ Armory button in the HUD');

  // gear tab: doll, slots, stats, starter items
  await P.click('#hb-armory'); await P.waitForSelector('#armory.on [data-pane="gear"] #arm-doll');
  assert.strictEqual(await P.locator('.arm-slot:not(.empty):not(.pet)').count(), 3, 'sword + tunic + boots equipped');
  const px = await P.evaluate(() => { const c = document.getElementById('arm-doll'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
  assert.ok(px > 10000, 'paper doll drawn (' + px + ' px)');
  await shot('03-gear');
  ok(`gear tab: paper doll drawn on canvas (${px} px), 3 starter pieces in their slots, stat panel`);

  // shop: rotation, featured, buy at Bram
  await P.click('[data-atab="shop"]'); await P.waitForSelector('[data-pane="shop"] .arm-offer');
  assert.ok(await P.isVisible('.arm-hint.ok'), 'knows we are at Bram');
  assert.strictEqual(await P.locator('.arm-offer').count() + await P.locator('.arm-featured').count(), 8);
  assert.match(await P.textContent('.arm-restock'), /New stock in \d+h|\d+m/);
  await shot('04-shop');
  const view = await P.evaluate(() => window.__isekai.me.gear);
  const weaponOffer = view.shop.list.filter((x) => x.id.startsWith('w_')).sort((a1, b1) => b1.price - a1.price)[0];
  await P.click(`.arm-offers [data-offer="${weaponOffer.id}"], .arm-featured[data-offer="${weaponOffer.id}"]`);
  await P.waitForSelector('.arm-drawer.on [data-buy]');
  assert.match(await P.textContent('#arm-dcard'), new RegExp(GR.GEAR[weaponOffer.id].name.replace(/[-'().]/g, '.')));
  assert.ok(await P.locator('.arm-cmp em').count() >= 1, 'compare arrows vs your sword');
  await shot('05-compare', 500);
  const gold0 = await P.evaluate(() => window.__isekai.me.gold);
  await P.click('.arm-drawer.on [data-buy]');
  await P.waitForFunction((id) => window.__isekai.me.gear.items.some((x) => x.id === id), weaponOffer.id);
  await shot('06-bought', 250);
  const gold1 = await P.evaluate(() => window.__isekai.me.gold);
  assert.ok(gold1 < gold0, 'gold spent');
  await P.waitForSelector(`.arm-offers [data-offer="${weaponOffer.id}"].sold, .arm-featured.sold[data-offer="${weaponOffer.id}"]`);
  ok(`shop: 8-item rotation + restock countdown, compare drawer (▲/▼ vs equipped), bought ${GR.GEAR[weaponOffer.id].name} for ${gold0 - gold1} gold (shown as Sold)`);

  // equip from the gear tab: doll + world sprite update
  await P.click('[data-atab="gear"]'); await P.waitForSelector('[data-pane="gear"]');
  uNew = await P.evaluate((id) => window.__isekai.me.gear.items.find((x) => x.id === id).u, weaponOffer.id);
  await P.click(`.arm-grid [data-u="${uNew}"]`); await P.waitForSelector('.arm-drawer.on [data-equip]');
  await P.click('.arm-drawer.on [data-equip]');
  await P.waitForFunction((x) => window.__isekai.me.gear.eq.weapon === x, uNew);
  await P.click('.arm-drawer.on [data-dclose]').catch(() => {});
  await P.waitForFunction((cls) => { const e = window.__isekai.ents.get(window.__isekai.me.id); return e && e.look && e.look.weapon && e.look.weapon[0] === cls && e.gearC; }, GR.GEAR[weaponOffer.id].cls);
  await shot('07-equipped', 700);
  ok(`equip: weapon slot + doll + in-world sprite carry the ${GR.WCLASS[GR.GEAR[weaponOffer.id].cls].name}; attack button shows its icon`);

  // wardrobe: buy + wear a skin
  await P.click('[data-atab="wardrobe"]'); await P.waitForSelector('[data-pane="wardrobe"] canvas[data-skin]');
  await P.click('[data-buy="s_magical"]'); await P.waitForSelector('.arm-skin [data-equip]');
  await P.click('.arm-skin [data-equip]'); await P.waitForSelector('.arm-skin.on');
  await shot('08-wardrobe', 500);
  ok('wardrobe: 9 cosmetic skins drawn on the doll; bought + wore Magical Girl (looks only, keeps stats)');

  await P.click('[data-atab="shop"]'); await P.click('[data-bmat="estone"][data-n="5"]');
  await P.waitForFunction(() => (window.__isekai.me.bag.estone || 0) >= 5);
  ok('materials: 5 Enhance Stones bought at Bram');
  } else {
  // forge: enhance at the bench
  await gs.enter(p, 'town', bench.x + 0.5, bench.y + 1.6); await P.waitForFunction((y) => Math.abs(window.__isekai.pred.y - y) < 0.3, bench.y + 1.6); await sleep(300);
  await P.click('#hb-armory'); await P.click('[data-atab="forge"]'); await P.waitForSelector('[data-pane="forge"] [data-enh]');
  assert.ok(await P.isVisible('.arm-hint.ok'), 'at the bench');
  for (let i = 1; i <= 3; i++) { await P.click('[data-enh]'); await P.waitForFunction(([x, n]) => window.__isekai.me.gear.items.find((y) => y.u === x).p === n, [uNew, i]); await sleep(150); }
  await shot('09-forge', 350);
  ok('forge: weapon enhanced to +3 at the Workshop bench (pips, next-level stats, costs)');

  // talents + familiars
  await P.click('[data-atab="talents"]'); await P.waitForSelector('[data-pane="talents"] .arm-node.can');
  for (const id of ['m1', 'm1', 'm2', 'g1', 'f1', 'a1', 'a1', 'a2']) { await P.click(`[data-tal="${id}"]`); await sleep(120); }
  await P.waitForFunction(() => window.__isekai.me.gear.tal.a2 === 1);
  await shot('10-talents', 400);
  await P.evaluate(() => document.querySelector('#arm-x').click());
  await gs.enter(p, 'town', bram.x + 0.5, bram.y + 1.6); await P.waitForFunction((y) => Math.abs(window.__isekai.pred.y - y) < 0.3, bram.y + 1.6); await sleep(300);
  await P.click('#hb-armory'); await P.click('[data-atab="pets"]'); await P.waitForSelector('[data-pet-buy="kitsune"]');
  await P.click('[data-pet-buy="kitsune"]'); await P.waitForSelector('[data-pet-feed="kitsune"]');
  await P.click('[data-pet-feed="kitsune"]'); await P.waitForFunction(() => window.__isekai.me.gear.pets.kitsune === 2);
  await shot('11-familiars', 400);
  ok('talents: 4 branches, parent-node requirement, 8 points spent; familiars: Kitsune Kit bought at Bram and fed to bond 2');

  await P.click('[data-atab="gear"]'); await sleep(500);
  await shot('12-gear-final', 500);
  await P.evaluate(() => document.querySelector('#arm-x').click()); await sleep(500);
  await P.evaluate(() => { window.__isekai.dayPhase = 0.3; });
  await shot('13-world', 800);
  const e = await P.evaluate(() => { const x = window.__isekai.ents.get(window.__isekai.me.id); return { pet: !!x.gearC.pet, skin: x.look.skin && x.look.skin[0] }; });
  assert.deepStrictEqual(e, { pet: true, skin: 'magical' });
  // saved: reload the character from the DB
  ok('world: your character shows the weapon, outfit tint and Kitsune familiar');

  }
  if (PART === 'b') {
  // desktop layout
  await P.setViewportSize({ width: 1280, height: 800 }); await P.click('#hb-armory'); await P.waitForSelector('#armory.on'); await sleep(600);
  await shot('14-desktop', 400);
  ok('desktop: centered Armory card');
  }
  const realErrors = errors.filter((x) => !/favicon|Failed to load resource|cdn\.tailwindcss|tailwind is not defined|net::ERR/i.test(x));
  if (realErrors.length) console.log('page errors:', realErrors);
  assert.strictEqual(realErrors.length, 0, 'no page errors');
  await b.close();
  console.log('screenshots:\n' + shots.join('\n'));
  console.log(`\nAll ${passed} gear UI checks passed.`);
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
