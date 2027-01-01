// Aethelgard: Reborn — world content as DATA (browser: window.AethContent; node: require). Add content here, not in code:
// places, NPCs, factions, quests (objectives), dialogue trees (conditions + effects DSL, see systems.js), guilds, careers,
// properties, companion species, world events and titles. All names are original to this game.
// Rules: in-game gold only. Duels and wagers stake in-game items / favor only. Romance and family are all-ages, fade-to-black.
(function (root, factory) {
  const C = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = C; else root.AethContent = C;
})(typeof self !== 'undefined' ? self : this, function () {
  // ---------------- world layout (metres; +x east, -z north). Terrain is 1024 x 1024 centred on 0,0 ----------------
  const WORLD = {
    size: 1024, water: 6, townHeight: 12,
    town: { x: 0, z: 0, r: 56 },
    river: { x0: 140, amp: 25, freq: 1 / 80, width: 20 },
    lake: { x: 178, z: 205, r: 62 },
    road: [[56, 2], [100, 6], [140, 12], [200, -8], [258, -30], [290, -140], [300, -260]],
    farmRoad: [[0, 56], [-10, 100]],
    highmarch: { x: 335, z: 120, r: 46, h: 22 },
    ruin: { x: 258, z: -34, r: 26 },
    rift: { x: 300, z: -282, r: 20 },
    dungeon: { x: 2000, z: 2000 }, // interior lives off-map
    spawn: { x: 4, z: 10 },
  };
  const POIS = [
    { id: 'lumina', name: 'Lumina', x: 0, z: 0, icon: '🏰', travel: true, kind: 'town' },
    { id: 'whisperwood', name: 'Whisperwood', x: 92, z: -60, icon: '🌲', travel: false, kind: 'wild' },
    { id: 'bridge', name: 'Stonebrook Bridge', x: 142, z: 11, icon: '🌉', travel: true, kind: 'landmark' },
    { id: 'lake', name: 'Mirror Lake', x: 178, z: 205, icon: '💧', travel: true, kind: 'landmark' },
    { id: 'ruin', name: 'Old Watch Ruin', x: 258, z: -34, icon: '🏚️', travel: true, kind: 'ruin' },
    { id: 'rift', name: 'Astral Rift', x: 300, z: -282, icon: '🌀', travel: true, kind: 'dungeon' },
    { id: 'highmarch', name: 'Highmarch Plateau', x: 335, z: 120, icon: '🚩', travel: true, kind: 'claim' },
    { id: 'farm', name: "Wren's Farm", x: -14, z: 104, icon: '🌾', travel: true, kind: 'farm' },
    { id: 'stable', name: 'Westgate Stables', x: -76, z: 6, icon: '🐎', travel: true, kind: 'stable' },
    { id: 'frostspire', name: 'Frostspire Overlook', x: 120, z: -370, icon: '🏔️', travel: true, kind: 'landmark' },
  ];

  const FACTIONS = {
    crown: { name: 'Crown of Aethel', desc: 'Queen Seraphine\'s realm, run in her illness by Regent Corvin Ashmark.' },
    accord: { name: 'Ember Accord', desc: 'Rebels who say the Regent is bleeding the kingdom dry.' },
    bandits: { name: 'Red Hand Bandits', desc: 'Cutthroats of the East Road.' },
    guild: { name: "Adventurers' Guild", desc: 'Registers the Reborn and posts bounties.' },
    thieves: { name: 'Quiet Coin', desc: 'Lumina\'s thieves, who keep to the shadows of the market.' },
    rift: { name: 'Rift-born', desc: 'Things that crawl out of the Astral Rifts.' },
  };

  // Named NPCs. model: KayKit preset; tint: outfit colour; spot: where they stand; romance: can be courted (all-ages).
  const NPCS = {
    mira: { name: 'Mira Vale', role: 'Guild receptionist', model: 'mage', tint: '#7fd0ff', spot: [-14, -12], faction: 'guild', romance: true, likes: ['p_mana', 'm_core'], dialog: 'mira' },
    borin: { name: 'Borin Ashfoot', role: 'Smith & Smiths\' Guild master', model: 'barbarian', tint: '#b06b3a', spot: [24, 14], faction: 'crown', romance: false, likes: ['m_ore'], dialog: 'borin', shop: 'smithy' },
    elsa: { name: 'Elsa Brightwater', role: 'Innkeeper of the Gilded Lantern', model: 'rogue', tint: '#ffcf70', spot: [18, -16], faction: 'crown', romance: true, likes: ['p_ration', 'm_pelt'], dialog: 'elsa' },
    tobin: { name: 'Tobin Reed', role: 'Market trader', model: 'rogue', tint: '#6dffb0', spot: [-4, 18], faction: 'crown', romance: false, likes: ['r_relic'], dialog: 'tobin', shop: 'market' },
    dain: { name: 'Captain Dain Harrow', role: 'Captain of the Lumina Guard', model: 'knight', tint: '#c8d4ff', spot: [46, 4], faction: 'crown', romance: true, likes: ['m_insignia'], dialog: 'dain' },
    rhea: { name: 'Rhea Thorn', role: 'A hooded stranger', model: 'rogue-hooded', tint: '#ff7a4d', spot: [14, -26], faction: 'accord', romance: true, likes: ['m_insignia', 'w_fang'], dialog: 'rhea' },
    lysander: { name: 'Envoy Lysander', role: 'Envoy of Regent Ashmark', model: 'mage', tint: '#d9b3ff', spot: [-2, -30], faction: 'crown', romance: false, likes: [], dialog: 'lysander' },
    sable: { name: 'Sable', role: 'Fence of the Quiet Coin', model: 'rogue-hooded', tint: '#3d3550', spot: [-38, 24], faction: 'thieves', romance: true, likes: ['r_relic', 'lockpick'], dialog: 'sable' },
    kael: { name: 'Kael Ardent', role: 'Guard & duelist', model: 'knight', tint: '#ff7ad9', spot: [8, 30], faction: 'crown', romance: false, likes: ['w_iron'], dialog: 'kael', duelist: true },
    iris: { name: 'Iris Fen', role: 'Herbalist', model: 'mage', tint: '#9dff8a', spot: [-26, -6], faction: 'crown', romance: true, likes: ['p_health', 'm_pelt'], dialog: 'iris' },
    wren: { name: 'Wren Hollis', role: 'Farmer', model: 'barbarian', tint: '#e6c27a', spot: [-8, 98], faction: 'crown', romance: true, likes: ['p_ration'], dialog: 'wren' },
    nell: { name: 'Nell', role: 'Orphan of the market square', model: 'rogue', tint: '#ffb3d9', spot: [4, 22], scale: 0.62, faction: 'crown', romance: false, likes: ['p_ration'], dialog: 'nell', child: true },
    hostler: { name: 'Osric', role: 'Stablemaster', model: 'barbarian', tint: '#8a6a4a', spot: [-72, 12], faction: 'crown', romance: false, likes: [], dialog: 'osric' },
    vask: { name: 'Vask the Red', role: 'Bandit chief', model: 'rogue-hooded', tint: '#ff4d4d', spot: null, faction: 'bandits', romance: false, likes: [], dialog: 'vask' },
  };

  // Quests: objectives are data. type talk(npc) | kill(kind, n) | reach(poi) | item(id) | flag(name) | boss(id).
  const QUESTS = {
    q_arrival: { name: 'Awakened Arrival', act: 1, giver: 'mira', steps: [
      { text: 'Speak with Mira at the Guild Hall.', type: 'talk', npc: 'mira' },
      { text: 'Collect your starter blade from Borin at the smithy.', type: 'talk', npc: 'borin' },
      { text: 'Return to Mira.', type: 'talk', npc: 'mira' }], reward: { gold: 30, xp: 80, merit: 30, fame: 2 } },
    q_road: { name: 'Trouble on the East Road', act: 1, giver: 'mira', steps: [
      { text: 'Hunt 3 wolves in the Whisperwood.', type: 'kill', kind: 'wolf', n: 3, poi: 'whisperwood' },
      { text: 'Deal with the Red Hand at the Old Watch ruin.', type: 'flag', flag: 'vask_dealt', poi: 'ruin' },
      { text: 'Report to Mira.', type: 'talk', npc: 'mira' }], reward: { gold: 80, xp: 200, merit: 60, fame: 5, item: 'a_leather' } },
    q_rift: { name: 'The Astral Rift', act: 1, giver: 'mira', steps: [
      { text: 'Enter the Astral Rift in the northern foothills.', type: 'reach', poi: 'rift' },
      { text: 'Find the Rift Seal Key and open the sealed gate.', type: 'flag', flag: 'rift_gate_open' },
      { text: 'Defeat the Hollow Warden.', type: 'boss', id: 'warden' },
      { text: 'Bring the Aethel Sigil back to Lumina.', type: 'talk', npc: 'mira' }], reward: { gold: 150, xp: 420, merit: 80, fame: 10, item: 'rift_shard' } },
    q_sigil: { name: 'The Sigil\'s Choice', act: 1, giver: 'mira', steps: [
      { text: 'Decide who holds the Aethel Sigil: Captain Dain (the Crown), Rhea Thorn (the Ember Accord) — or keep it and claim Highmarch.', type: 'flag', flag: 'act1_done' }],
      reward: { xp: 300, fame: 15 } },
    // side quests (seed content for the frameworks)
    q_herbs: { name: 'Fever in the Lanes', act: 1, giver: 'iris', steps: [
      { text: 'Bring Iris 2 Wolf Pelts for poultices.', type: 'item', id: 'm_pelt', n: 2 },
      { text: 'Return to Iris.', type: 'talk', npc: 'iris' }], reward: { gold: 40, xp: 90, karma: 8, fame: 2 } },
    q_duel: { name: 'Kael\'s Challenge', act: 1, giver: 'kael', steps: [
      { text: 'Win a Binding Pact duel against Kael (non-lethal).', type: 'flag', flag: 'kael_beaten' }], reward: { xp: 120, fame: 6 } },
  };

  const ACT1_ENDINGS = {
    crown: { title: 'Knight-Warden of Lumina', text: 'You kneel before Captain Dain and the Sigil goes to the Queen. The Crown names you Knight-Warden. The Ember Accord swears you are the Regent\'s dog.',
      set: { control_lumina: 'crown', guards: 'friendly', accord: 'hostile', title_knight: true }, spawns: ['accord_raiders'] },
    accord: { title: 'Ember of the Uprising', text: 'Rhea raises the Sigil over the market and Lumina\'s gates open to the Ember Accord. The Regent\'s soldiers now hunt you on the roads.',
      set: { control_lumina: 'accord', guards: 'friendly', crown: 'hostile', title_rebel: true }, spawns: ['royal_patrols'] },
    sovereign: { title: 'Sovereign of Highmarch', text: 'You keep the Sigil. Across the river the Highmarch plateau answers its light — a land with no lord. You plant your banner and found your own realm.',
      set: { control_lumina: 'crown', guards: 'wary', crown: 'wary', accord: 'wary', highmarch_claimed: true, title_sovereign: true }, spawns: ['claim_jumpers'] },
  };

  // ---------------- dialogue (conditions + effects DSL: see systems.js evalCond / applyEffects) ----------------
  const D = (start, nodes) => ({ start, nodes });
  const DIALOGUE = {
    mira: D('root', {
      root: { text: 'Welcome to the Adventurers\' Guild of Lumina. Another Reborn, fresh from the Awakening Chamber? The stars have been busy.', choices: [
        { text: 'I\'m ready to register.', if: '!quest:q_arrival & !done:q_arrival', to: 'reg' },
        { text: 'Borin gave me a blade.', if: 'quest:q_arrival=2', to: 'arr_done' },
        { text: 'Any work on the East Road?', if: 'done:q_arrival & !quest:q_road & !done:q_road', to: 'road' },
        { text: 'The road is clear. Vask is dealt with.', if: 'quest:q_road=2', to: 'road_done' },
        { text: 'Tell me about the Astral Rift.', if: 'done:q_road & !quest:q_rift & !done:q_rift', to: 'rift' },
        { text: 'I carry the Aethel Sigil.', if: 'quest:q_rift=3', to: 'sigil' },
        { text: 'About the Sigil…', if: 'quest:q_sigil=0', to: 'sigil2' },
        { text: 'Guild business (join, rank, jobs).', to: 'guild' },
        { text: 'You seem tired, Mira. Walk with me after your shift?', if: 'aff:mira>=45 & !rel:mira=partner', to: 'flirt' },
        { text: 'Farewell.', to: null }] },
      reg: { text: 'Name, oath, signature — done. You\'re Rank F. Rank is earned in Royal Merit: bounties, captures, quests. First task: Borin the smith owes every new Reborn a blade.', choices: [
        { text: 'On my way. (Accept)', do: 'quest:q_arrival=1|aff:mira+5|join:adventurers', to: null },
        { text: 'A free sword? Generous guild.', do: 'quest:q_arrival=1|aff:mira+2|join:adventurers', to: 'reg2' }] },
      reg2: { text: 'Generous Crown. The Regent pays for it. Some say he pays for a lot of things he shouldn\'t.', choices: [{ text: 'Noted.', do: 'path:accord+1', to: null }, { text: 'The Crown keeps order.', do: 'path:crown+1', to: null }] },
      arr_done: { text: 'Good steel. You\'re officially an adventurer. Here is your stipend — and my advice: don\'t die.', choices: [{ text: 'Thanks, Mira.', do: 'quest:q_arrival=done|aff:mira+5', to: 'road' }] },
      road: { text: 'Wolves from the Whisperwood are hitting the road, and the Red Hand bandits hold the Old Watch ruin east of the bridge. Thin the wolves, then deal with their chief, Vask.', choices: [
        { text: 'I\'ll clear the road.', do: 'quest:q_road=0', to: null }, { text: 'Later.', to: null }] },
      road_done: { text: 'The caravans are already moving again. And that letter you found… a Regent\'s seal on bandit pay. Keep that quiet.', choices: [
        { text: 'The people should know.', do: 'quest:q_road=done|path:accord+1|karma+3', to: 'rift' },
        { text: 'I\'ll take it to Captain Dain.', do: 'quest:q_road=done|path:crown+1', to: 'rift' },
        { text: 'Leverage is worth more than gossip.', do: 'quest:q_road=done|path:sovereign+1', to: 'rift' }] },
      rift: { text: 'An Astral Rift tore open in the northern foothills. Something in it calls itself the Hollow Warden, guarding a relic older than the kingdom: the Aethel Sigil. Whoever holds it may claim a throne.', choices: [
        { text: 'I\'ll go in.', do: 'quest:q_rift=0', to: null }, { text: 'Not yet.', to: null }] },
      sigil: { text: 'Stars above… the Sigil. Every banner in Aethelgard will want this. Dain, the rebels, the Regent. It chose YOU, though.', choices: [{ text: 'Then I\'ll choose who it serves.', do: 'quest:q_rift=done|quest:q_sigil=0', to: 'sigil2' }] },
      sigil2: { text: 'Captain Dain waits at the east gate for the Crown. Rhea Thorn is at the inn — yes, THAT Rhea. Or you could walk to Highmarch and plant your own banner. This choice will change Lumina.', choices: [{ text: 'I need to think.', to: null }] },
      guild: { text: 'Guild services. Founding your own guild needs Rank D and 500 gold for the charter.', choices: [
        { text: 'Open the guild ledger.', do: 'open:guild', to: null }, { text: 'Back.', to: 'root' }] },
      flirt: { text: '…I\'d like that. Nobody asks the receptionist anything but "where\'s my reward".', choices: [{ text: '(Walk her home.)', do: 'aff:mira+10|romance:mira', to: null }, { text: 'Another time.', to: null }] },
    }),
    borin: D('root', {
      root: { text: 'Hah, another star-touched. Hands like yours have never held a hammer.', choices: [
        { text: 'Mira sent me for a blade.', if: 'quest:q_arrival=1', to: 'blade' },
        { text: 'Let me see your wares.', do: 'open:shop:smithy', to: null },
        { text: 'Teach me smithing (join the Smiths\' Guild).', if: '!guild:smiths', to: 'join' },
        { text: 'I want to work the forge.', if: 'guild:smiths', do: 'open:forge', to: null },
        { text: 'Farewell.', to: null }] },
      blade: { text: 'Here — Lumina iron, balanced for a beginner. Bring it back nicked and I\'ll sharpen it for free.', choices: [
        { text: 'It\'s beautiful. Thank you.', do: 'give:w_iron|quest:q_arrival+1|aff:borin+6', to: null },
        { text: 'Is that all?', do: 'give:w_iron|quest:q_arrival+1|aff:borin-3', to: null }] },
      join: { text: 'Bring me ore and sweat. Guild dues are 40 gold — you get forge time, the blacksmith career, and my patience.', choices: [
        { text: 'Pay 40 gold and join.', if: 'gold>=40', do: 'gold-40|join:smiths|career:blacksmith|aff:borin+8', to: null }, { text: 'Later.', to: null }] },
    }),
    elsa: D('root', {
      root: { text: 'Welcome to the Gilded Lantern! Warm stew, warmer gossip.', choices: [
        { text: 'A room for the night (10 gold: rest & heal).', if: 'gold>=10', do: 'gold-10|rest|aff:elsa+1', to: null },
        { text: 'Any gossip?', to: 'gossip' },
        { text: 'Recruits for hire? (guild members)', if: 'ownguild', do: 'open:recruits', to: null },
        { text: 'Your smile lights this place more than the lanterns.', if: 'aff:elsa>=40 & !rel:elsa=partner', to: 'flirt' },
        { text: 'Farewell.', to: null }] },
      gossip: { text: 'The Regent hasn\'t let anyone see the Queen in a year. The hooded one in the corner? Folk say she\'s Rhea Thorn herself. And the Quiet Coin is hiring in the west lanes.', choices: [{ text: 'Thanks.', do: 'aff:elsa+2', to: null }] },
      flirt: { text: 'Flatterer. …Come back when the common room\'s empty. I\'ll save you the good stew.', choices: [{ text: 'It\'s a date.', do: 'aff:elsa+8|romance:elsa', to: null }] },
    }),
    tobin: D('root', {
      root: { text: 'Potions, picks, and pretty things! Fair prices — fairer if folk like you.', choices: [
        { text: 'Show me your stock.', do: 'open:shop:market', to: null },
        { text: 'I want a stall of my own.', to: 'stall' },
        { text: 'Farewell.', to: null }] },
      stall: { text: 'The corner stall is for sale: 250 gold. Stock it, set prices, and it sells while you adventure. Hire a clerk and it runs even when you\'re away.', choices: [
        { text: 'Buy the stall (250 gold).', if: 'gold>=250 & !own:stall_corner', do: 'gold-250|buy:stall_corner|career:merchant', to: null },
        { text: 'Manage my stall.', if: 'own:stall_corner', do: 'open:business', to: null },
        { text: 'Not now.', to: null }] },
    }),
    dain: D('root', {
      root: { text: 'Keep your blade sheathed inside the walls, Reborn.', choices: [
        { text: 'I carry the Aethel Sigil. The Crown should have it.', if: 'quest:q_sigil=0', to: 'crown' },
        { text: 'I\'d like to take guard shifts.', if: '!ending & !outlaw', do: 'career:guard', to: 'guard' },
        { text: 'I want to pay off my bounty.', if: 'bounty>0', to: 'bounty' },
        { text: 'Farewell.', to: null }] },
      crown: { text: 'Then kneel, and rise as the Queen\'s own. The Regent will not like a hero he did not buy. I do.', choices: [
        { text: '(Kneel) For the Queen.', do: 'ending:crown|aff:dain+20|aff:rhea-40|quest:q_sigil=done', to: null },
        { text: 'Not yet.', to: null }] },
      guard: { text: 'Shifts pay 25 gold a day. Walk the wall, catch thieves, keep the peace. Report at dusk.', choices: [{ text: 'Understood.', to: null }] },
      bounty: { text: 'Pay what you owe and we\'ll forget your face.', choices: [{ text: 'Pay the bounty.', if: 'gold>=bounty', do: 'paybounty', to: null }, { text: 'No.', to: null }] },
    }),
    rhea: D('root', {
      root: { text: '(She doesn\'t look up.) You\'re the one the stars spat out. Sit. Or don\'t.', choices: [
        { text: 'Who are you?', to: 'who' },
        { text: 'The Sigil belongs to the people. Take it.', if: 'quest:q_sigil=0', to: 'accord' },
        { text: 'I found a letter: the Regent pays the bandits.', if: 'flag:regent_letter', to: 'letter' },
        { text: 'Farewell.', to: null }] },
      who: { text: 'Someone who remembers what this kingdom was before the Regent. The Ember Accord feeds the villages he starves.', choices: [{ text: 'I\'ll listen.', do: 'path:accord+1|aff:rhea+5', to: null }, { text: 'Rebels are still rebels.', do: 'path:crown+1|aff:rhea-5', to: null }] },
      letter: { text: 'Proof. Finally. You could make a lot of enemies with that letter, Reborn — or a lot of friends.', choices: [{ text: 'It\'s yours.', do: 'path:accord+2|aff:rhea+15|flag:letter_to_rhea', to: null }, { text: 'I\'ll keep it.', do: 'path:sovereign+1', to: null }] },
      accord: { text: 'Then tonight Lumina wakes up free. The guards who stay loyal to the Regent will not forgive you.', choices: [
        { text: 'Let it burn bright. (Give her the Sigil)', do: 'ending:accord|aff:rhea+25|aff:dain-40|quest:q_sigil=done', to: null },
        { text: 'Not yet.', to: null }] },
    }),
    lysander: D('root', {
      root: { text: 'The Regent rewards the reasonable. Are you reasonable, Reborn?', choices: [
        { text: 'Depends on the reward.', do: 'path:crown+1|karma-2', to: 'offer' },
        { text: 'I\'ve seen what the Regent "rewards".', if: 'flag:regent_letter', do: 'path:accord+1|aff:lysander-10', to: null },
        { text: 'Farewell.', to: null }] },
      offer: { text: 'Gold for information on the Ember Accord. Think on it.', choices: [{ text: 'Maybe.', to: null }] },
    }),
    sable: D('root', {
      root: { text: 'Quiet voice, quick hands. What do you want?', choices: [
        { text: 'Sell "found" goods to you.', if: 'guild:thieves', do: 'open:shop:fence', to: null },
        { text: 'I want in with the Quiet Coin.', if: '!guild:thieves', to: 'join' },
        { text: 'A contract for the guild?', if: 'guild:thieves', to: 'job' },
        { text: 'Farewell.', to: null }] },
      join: { text: 'Prove your fingers. The locked chest in the empty house south of the well. Bring me what\'s inside — nobody gets hurt.', choices: [
        { text: 'Consider it done.', do: 'flag:thief_trial|aff:sable+3', to: null }, { text: 'Stealing? No.', do: 'karma+2|aff:sable-3', to: null }] },
      job: { text: 'Contracts come through the ledger. Send your people or go yourself.', choices: [{ text: 'Open the ledger.', do: 'open:guild', to: null }] },
    }),
    kael: D('root', {
      root: { text: 'You have a Reborn\'s swagger. Care to test it? Non-lethal. Loser pays the wager.', choices: [
        { text: 'Binding Pact: duel for 20 gold.', if: 'gold>=20', do: 'duel:kael', to: null },
        { text: 'Maybe later.', to: null }] },
    }),
    iris: D('root', {
      root: { text: 'Mind the drying herbs! Are you hurt?', choices: [
        { text: 'Need help with anything?', if: '!quest:q_herbs & !done:q_herbs', to: 'herbs' },
        { text: 'Here are the pelts.', if: 'quest:q_herbs=0 & item:m_pelt>=2', do: 'take:m_pelt*2|quest:q_herbs+1', to: 'thanks' },
        { text: 'Here are the pelts.', if: 'quest:q_herbs=1', to: 'thanks' },
        { text: 'Walk the gardens with me?', if: 'aff:iris>=45 & !rel:iris=partner', to: 'flirt' },
        { text: 'Farewell.', to: null }] },
      herbs: { text: 'A fever in the west lanes. Wolf pelts make the best poultice wraps. Two would do.', choices: [{ text: 'I\'ll bring them.', do: 'quest:q_herbs=0', to: null }] },
      thanks: { text: 'You\'ve saved more people today than any sword. Thank you.', choices: [{ text: 'Glad to help.', do: 'quest:q_herbs=done|aff:iris+12', to: null }] },
      flirt: { text: '(She laughs, a little pink.) Only if you carry the basket.', choices: [{ text: 'Deal.', do: 'aff:iris+10|romance:iris', to: null }] },
    }),
    wren: D('root', {
      root: { text: 'Mind the wheat! Oh — an adventurer. Need something?', choices: [
        { text: 'Rent a field plot (60 gold).', if: 'gold>=60 & !own:plot_wren', do: 'gold-60|buy:plot_wren|career:farmer', to: 'plot' },
        { text: 'Tend my plot.', if: 'own:plot_wren', do: 'open:farm', to: null },
        { text: 'Your dog had puppies? I\'d give one a home (30 gold).', if: 'gold>=30 & !companion:dog', do: 'gold-30|pet:dog', to: null },
        { text: 'Farewell.', to: null }] },
      plot: { text: 'It\'s yours. Plant seed, come back after a day or so, sell what grows.', choices: [{ text: 'Thanks, Wren.', do: 'aff:wren+5', to: null }] },
    }),
    nell: D('root', {
      root: { text: 'Got a copper? …No? That\'s fine. Nobody does.', choices: [
        { text: 'Here, have a ration.', if: 'item:p_ration>=1', do: 'take:p_ration|aff:nell+10|karma+3', to: null },
        { text: 'Would you like a home? (Adopt Nell)', if: 'aff:nell>=30 & house', do: 'adopt:nell', to: 'adopt' },
        { text: 'Farewell.', to: null }] },
      adopt: { text: 'A real home? With a door that\'s MINE? …Yes. Yes!', choices: [{ text: 'Welcome to the family.', to: null }] },
    }),
    osric: D('root', {
      root: { text: 'Finest horses west of the river.', choices: [
        { text: 'Buy a horse (150 gold).', if: 'gold>=150 & !companion:horse', do: 'gold-150|pet:horse', to: 'bought' },
        { text: 'Farewell.', to: null }] },
      bought: { text: 'Her name\'s yours to give. Whistle (H) and she\'ll come.', choices: [{ text: 'Thanks.', to: null }] },
    }),
    vask: D('root', {
      root: { text: '(Vask staggers, blade low.) Enough! Enough. You\'ve won. What now, Reborn?', choices: [
        { text: 'Surrender to the guard. Justice.', do: 'flag:vask_dealt|flag:vask_jailed|karma+5|merit+10|path:crown+1', to: 'letter' },
        { text: 'Join my cause instead. (Recruit)', do: 'flag:vask_dealt|recruit:vask|path:sovereign+1|karma-2', to: 'letter' },
        { text: 'Go. Leave the road and never come back.', do: 'flag:vask_dealt|flag:vask_spared|karma+3|fame+2', to: 'letter' }] },
      letter: { text: 'Before you go… take this. The gold we were paid came in Regent\'s sealed purses. Ask yourself why.', choices: [{ text: '(Take the letter.)', do: 'flag:regent_letter', to: null }] },
    }),
  };

  // ---------------- guilds ----------------
  const GUILDS = {
    adventurers: { name: "Adventurers' Guild", leader: 'mira', perk: 'Bounties and quests grant Royal Merit.', join: 'register with Mira' },
    smiths: { name: "Smiths' Guild", leader: 'borin', perk: 'Forge access: smithing minigame, blacksmith career.', join: 'pay Borin 40 gold' },
    thieves: { name: 'Quiet Coin', leader: 'sable', perk: 'Fence stolen goods, lockpick contracts.', join: "pass Sable's trial" },
  };
  const GUILD_RANKS = ['Initiate', 'Member', 'Veteran', 'Officer'];
  const RECRUIT_NAMES = ['Ansel', 'Brisa', 'Corra', 'Dunstan', 'Edda', 'Faelan', 'Gwyn', 'Halvard', 'Ilse', 'Joren', 'Kestra', 'Lorne', 'Maelis', 'Orin', 'Perrin', 'Quill', 'Rowan', 'Saoirse', 'Tamsin', 'Ulric'];
  const GUILD_JOBS = [
    { id: 'escort', name: 'Escort a caravan to the bridge', hours: 6, power: 14, gold: [40, 70], fame: 1, risk: 0.10 },
    { id: 'wolves', name: 'Cull wolves in the Whisperwood', hours: 8, power: 20, gold: [50, 90], fame: 2, risk: 0.18, loot: 'm_pelt' },
    { id: 'ore', name: 'Mine iron in the foothills', hours: 10, power: 12, gold: [20, 40], fame: 0, risk: 0.08, loot: 'm_ore' },
    { id: 'rift', name: 'Seal a minor rift tear', hours: 12, power: 34, gold: [110, 180], fame: 4, risk: 0.30, loot: 'm_core' },
    { id: 'heist', name: 'Quiet Coin: lift a noble\'s ledger', hours: 8, power: 22, gold: [90, 140], fame: 0, karma: -4, risk: 0.22, guild: 'thieves' },
  ];

  // ---------------- careers / property / economy ----------------
  const CAREERS = {
    adventurer: { name: 'Adventurer', desc: 'Quests and bounties. Always available.' },
    blacksmith: { name: 'Blacksmith', desc: 'Forge gear at Borin\'s anvil (timing minigame). Needs the Smiths\' Guild.' },
    merchant: { name: 'Merchant', desc: 'Own a stall or shop, set stock and prices, hire a clerk.' },
    farmer: { name: 'Farmer', desc: 'Rent a plot at Wren\'s farm, plant, harvest, sell.' },
    guard: { name: 'Guard', desc: 'Daily wage from Captain Dain; catch thieves during events.' },
  };
  const PROPERTIES = {
    house_rosewood: { name: 'Rosewood Cottage', kind: 'house', price: 400, x: -34, z: 30, desc: 'A snug house in Lumina: bed, storage, room for a family.' },
    house_millview: { name: 'Millview House', kind: 'house', price: 650, x: -22, z: 118, desc: 'A farmhouse by the mill: room for a larger household.' },
    stall_corner: { name: 'Corner Market Stall', kind: 'shop', price: 250, x: -10, z: 16, desc: 'Sell goods while you adventure.' },
    plot_wren: { name: 'Field Plot at Wren\'s', kind: 'plot', price: 60, x: -30, z: 92, desc: 'Grow wheat and herbs.' },
  };
  const CROPS = { wheat: { name: 'Wheat', hours: 18, seed: 2, yield: ['p_ration', 3] }, herb: { name: 'Healing Herb', hours: 30, seed: 6, yield: ['p_health', 2] } };
  const SETTLEMENT_BUILDINGS = {
    hall: { name: 'Sovereign Hall', gold: 300, mats: { m_ore: 4 }, model: 'Bell_Tower', prosperity: 5 },
    house: { name: 'Settler House', gold: 120, mats: { m_pelt: 2 }, model: 'House_1', prosperity: 2, residents: 3 },
    smithy: { name: 'Forge', gold: 200, mats: { m_ore: 6 }, model: 'Blacksmith', prosperity: 3 },
    well: { name: 'Well', gold: 60, mats: {}, model: 'Well', prosperity: 1 },
    tower: { name: 'Watchtower', gold: 150, mats: { m_ore: 3 }, model: 'Watchtower', prosperity: 1, defense: 3 },
    stable: { name: 'Beast Pens', gold: 140, mats: { m_pelt: 2 }, model: 'Stable', prosperity: 2, monsters: 4 },
  };

  // ---------------- companions / monsters ----------------
  const SPECIES = {
    wolf: { name: 'Wolf', model: 'Wolf', hp: 60, atk: 9, speed: 7.5, tame: 'soulname', evolve: 'Dire Wolf', hostile: true },
    dog: { name: 'Hound', model: 'Husky', hp: 50, atk: 7, speed: 7.5, tame: 'buy', evolve: 'Warhound' },
    fox: { name: 'Fox', model: 'Fox', hp: 35, atk: 5, speed: 8, tame: 'feed', evolve: 'Ember Fox', finds: true },
    stag: { name: 'Stag', model: 'Stag', hp: 80, atk: 8, speed: 8.5, tame: 'feed', evolve: 'Moon Stag' },
    horse: { name: 'Horse', model: 'Horse', hp: 90, atk: 4, speed: 14, tame: 'buy', mount: true, evolve: 'Skyrunner' },
    spider: { name: 'Cave Spider', model: 'Spider', hp: 45, atk: 8, speed: 6, tame: 'soulname', evolve: 'Silk Queen', hostile: true },
    rat: { name: 'Giant Rat', model: 'Rat', hp: 25, atk: 4, speed: 6, tame: 'feed', evolve: 'Rat King' },
  };

  // ---------------- world events (the director picks by condition + weight + cooldown) ----------------
  const EVENTS = [
    { id: 'caravan', name: 'Merchant Caravan', size: 'small', weight: 5, cooldown: 10, when: 'day', where: 'road', text: 'A merchant caravan rolls along the East Road.' },
    { id: 'ambush', name: 'Road Ambush', size: 'small', weight: 4, cooldown: 8, where: 'wild', text: 'Ambush! Cutthroats leap from the brush.', cond: '!flag:road_safe_today' },
    { id: 'theft', name: 'Pickpocket!', size: 'small', weight: 3, cooldown: 12, where: 'town', text: 'A thief snatched a purse in the market!' },
    { id: 'festival', name: 'Lantern Festival', size: 'large', weight: 2, cooldown: 48, when: 'night', where: 'town', text: 'The Lantern Festival lights up Lumina: merchants discount 15%, everyone is in good spirits.' },
    { id: 'wedding', name: 'A Wedding in the Square', size: 'small', weight: 2, cooldown: 30, when: 'day', where: 'town', text: 'Wedding bells in the square! Guests are in a generous mood.' },
    { id: 'migration', name: 'Stag Migration', size: 'small', weight: 3, cooldown: 16, where: 'wild', text: 'A herd of stags migrates across the meadows.' },
    { id: 'incursion', name: 'Rift Incursion', size: 'large', weight: 2, cooldown: 24, where: 'wild', text: 'The sky tears: rift wraiths pour out near the road!', cond: 'done:q_road' },
    { id: 'plague', name: 'Lane Fever', size: 'large', weight: 1, cooldown: 60, where: 'town', text: 'A fever spreads in the west lanes. Iris needs healing supplies.', cond: '!quest:q_herbs' },
    { id: 'dragon', name: 'Drake Sighting', size: 'large', weight: 1, cooldown: 72, where: 'any', text: 'A great drake passes over the mountains, its roar shaking the pines…', cond: 'done:q_rift' },
    { id: 'accord_raid', name: 'Accord Raiders', size: 'small', weight: 4, cooldown: 14, where: 'wild', text: 'Ember Accord raiders hunt the Knight-Warden!', cond: 'world:accord=hostile' },
    { id: 'royal_patrol', name: 'Royal Patrol', size: 'small', weight: 4, cooldown: 14, where: 'wild', text: 'A royal patrol spots you — the Regent wants the Sigil back!', cond: 'world:crown=hostile' },
    { id: 'nemesis', name: 'A Nemesis Returns', size: 'small', weight: 3, cooldown: 20, where: 'wild', text: 'Someone you wronged has come for revenge.', cond: 'nemesis' },
  ];

  const TITLES = [
    { id: 'unknown', name: 'Unknown Reborn', cond: 'fame<10' },
    { id: 'hero', name: 'Hero of Lumina', cond: 'fame>=20 & karma>=30' },
    { id: 'outlaw', name: 'Outlaw of the East Road', cond: 'karma<=-30' },
    { id: 'shadow', name: 'Shadow of the Quiet Coin', cond: 'guild:thieves & karma<=0' },
    { id: 'knight', name: 'Knight-Warden', cond: 'world:title_knight' },
    { id: 'rebel', name: 'Ember of the Uprising', cond: 'world:title_rebel' },
    { id: 'sovereign', name: 'Sovereign of Highmarch', cond: 'world:title_sovereign' },
    { id: 'wanderer', name: 'Wandering Blade', cond: 'fame>=10' },
  ];

  return { WORLD, POIS, FACTIONS, NPCS, QUESTS, ACT1_ENDINGS, DIALOGUE, GUILDS, GUILD_RANKS, GUILD_JOBS, RECRUIT_NAMES, CAREERS, PROPERTIES, CROPS, SETTLEMENT_BUILDINGS, SPECIES, EVENTS, TITLES };
});
