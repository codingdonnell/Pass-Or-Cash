// Isekai mini-MMO: the game server's side of the armory (gear shop, equipment, forge, talents, familiars).
// game-server.js hands every { t: 'gear' } message here. In-game gold only; the rules live in gear.js.
const G = require('./data');
const L = require('./logic');
const GEAR = require('./gear');
const W = require('./law');

// ctx: helpers from game-server.js (send, meMsg, dirty, saveNow, recalc, bcast, nearNpc, nearHome, nearOwnBuilding, jailed, st, priceMult)
function make(ctx) {
  const { send, dirty, saveNow, recalc, bcast, nearNpc, nearHome, nearOwnBuilding, jailed, st } = ctx;
  const toast = (p, text) => send(p, { t: 'toast', text });
  const atMerchant = (p) => p.inst && p.inst.zone === 'town' && nearNpc(p, 'shop');
  const atBench = (p) => (p.inst && p.inst.zone === 'town' && nearNpc(p, 'craft')) || nearHome(p) || nearOwnBuilding(p, 'workshop') || nearOwnBuilding(p, 'cabin');
  function after(p, res, { look = false, save = false } = {}) {
    recalc(p);
    if (look && p.inst) bcast(p.inst, { t: 'upd', id: p.id, look: GEAR.look(p.ch), maxhp: p.stats.hp });
    if (save) saveNow(p); else dirty(p);
    send(p, { t: 'gear-fx', ...res });
    send(p, ctx.meMsg(p));
  }
  function op(p, msg) {
    const o = String(msg.op || '');
    if (o === 'view') return send(p, ctx.meMsg(p));
    if (jailed(p)) return toast(p, 'You are in jail.');
    if (p.busy) return toast(p, 'One moment…');
    const mult = ctx.priceMult(p);
    try {
      switch (o) {
        case 'buy': {
          if (!atMerchant(p)) return toast(p, 'Visit Merchant Bram in Lumina Town to shop the Armory.');
          if (W.refuses(st(p), 'shop')) return toast(p, '“I don\'t sell to criminals.”');
          const r = GEAR.buy(p.ch, String(msg.id), { priceMult: mult });
          const g = GEAR.GEAR[r.id];
          return after(p, { op: 'buy', u: r.u, id: r.id, price: r.price, rarity: g.rarity, text: `Bought ${g.name} for ${r.price} gold.` }, { save: true });
        }
        case 'buy-mat': {
          if (!atMerchant(p)) return toast(p, 'Visit Merchant Bram to buy materials.');
          if (W.refuses(st(p), 'shop')) return toast(p, '“I don\'t sell to criminals.”');
          const r = GEAR.buyMaterial(p.ch, String(msg.item), msg.n, L.addItem, { priceMult: mult });
          return after(p, { op: 'buy-mat', item: r.item, n: r.n, price: r.price, text: `Bought ${r.n} ${G.ITEMS[r.item].name} for ${r.price} gold.` }, { save: true });
        }
        case 'sell': {
          if (!atMerchant(p)) return toast(p, 'Visit Merchant Bram to sell gear.');
          const it = p.ch.gear.items.find((x) => x.u === Number(msg.u)); const name = it ? GEAR.GEAR[it.id].name : '';
          const r = GEAR.sellGear(p.ch, msg.u);
          return after(p, { op: 'sell', gold: r.gold, text: `Sold ${name} for ${r.gold} gold.` }, { save: true });
        }
        case 'equip': {
          const r = GEAR.equip(p.ch, msg.u); const it = p.ch.gear.items.find((x) => x.u === Number(msg.u));
          return after(p, { op: 'equip', u: it.u, slot: r.slot, id: it.id, rarity: GEAR.GEAR[it.id].rarity }, { look: true });
        }
        case 'unequip': { const r = GEAR.unequip(p.ch, String(msg.slot)); return after(p, { op: 'unequip', slot: r.slot }, { look: true }); }
        case 'enhance': {
          if (!atBench(p)) return toast(p, 'Enhancing needs a crafting bench: the Workshop in town, your home, or your land\'s cabin/workshop.');
          const r = GEAR.enhance(p.ch, msg.u); const it = p.ch.gear.items.find((x) => x.u === r.u);
          return after(p, { op: 'enhance', u: r.u, plus: r.plus, id: it.id, rarity: GEAR.GEAR[it.id].rarity, text: `${GEAR.GEAR[it.id].name} is now +${r.plus}!` }, { look: true, save: r.plus >= 5 });
        }
        case 'forge': {
          if (!atBench(p)) return toast(p, 'Forging needs a crafting bench: the Workshop in town, your home, or your land\'s cabin/workshop.');
          const r = GEAR.forge(p.ch, String(msg.id)); const g = GEAR.GEAR[r.id];
          return after(p, { op: 'forge', u: r.u, id: r.id, rarity: g.rarity, text: `Forged ${g.name}!` }, { save: true });
        }
        case 'salvage': {
          if (!atBench(p)) return toast(p, 'Salvaging needs a crafting bench.');
          const it = p.ch.gear.items.find((x) => x.u === Number(msg.u)); const name = it ? GEAR.GEAR[it.id].name : '';
          const r = GEAR.salvage(p.ch, msg.u, L.addItem);
          return after(p, { op: 'salvage', got: r.got, text: `Salvaged ${name}: ` + Object.entries(r.got).map(([k, n]) => `${n} ${G.ITEMS[k].name}`).join(', ') }, { save: true });
        }
        case 'talent': { const r = GEAR.talent(p.ch, String(msg.id)); return after(p, { op: 'talent', id: r.id, rank: r.rank }); }
        case 'respec': { const r = GEAR.respec(p.ch); return after(p, { op: 'respec', text: `Talents reset for ${r.cost} gold (${r.refunded} points back).` }, { save: true }); }
        case 'pet-buy': {
          if (!atMerchant(p)) return toast(p, 'Bram\'s familiar corner is at his stall in Lumina Town.');
          const r = GEAR.buyPet(p.ch, String(msg.id), { priceMult: mult });
          return after(p, { op: 'pet-buy', pet: r.pet, text: `${GEAR.PETS[r.pet].name} joined you!` }, { look: true, save: true });
        }
        case 'pet-set': { const r = GEAR.setPet(p.ch, msg.id ? String(msg.id) : null); return after(p, { op: 'pet-set', pet: r.pet }, { look: true }); }
        case 'pet-feed': { const r = GEAR.feedPet(p.ch, String(msg.id)); return after(p, { op: 'pet-feed', pet: r.pet, level: r.level, text: `${GEAR.PETS[r.pet].name} reached bond ${r.level}!` }, { save: true }); }
        default: return toast(p, 'Unknown armory action.');
      }
    } catch (e) { toast(p, e.message); }
  }
  // First login after the update (or a new character): starter kit + a one-time, non-blocking Armory banner.
  function welcome(p) {
    const s = p.ch.gear; if (!s || !s.welcome) return;
    s.welcome = false; dirty(p);
    send(p, { t: 'gear-welcome', title: 'The Armory is open', text: 'Weapons, outfits, talents & familiars for in-game gold. Your starter kit is equipped!' });
  }
  return { op, welcome };
}

module.exports = { make };
