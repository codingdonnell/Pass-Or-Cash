# Aethelgard: Reborn — design + architecture

A single-player 3D open-world RPG inside Pass or Cash, played in the phone browser (Android Chrome first) and on desktop.
Owner's brief: "a real world" you explore in 3D, a premium stylized look, and systems that can keep growing.

**Hard rules (every version):** in-game currency only (gold, Royal Merit). No real money, no Pass or Cash tokens, no
purchases, no loot boxes, no wagering of anything real. Duels and pacts stake in-game items and favor only. All names
are original: no anime or other studios' trademarks, and no other game franchise's names in the game. Romance and family
are all-ages and non-explicit: courtship, marriage and family happen off-screen (fade to black).

---

## 1. The vision (owner, 2027-01-01)

1. **Graphics.** Modern and up to date: PBR materials, CC0 PBR textures and HDRI lighting, ACES tone mapping, sRGB, bloom,
   subtle ambient occlusion and colour grading (off on Low), soft shadows, animated grass and water with reflections,
   volumetric-looking fog and sun glow, quality CC0 animated characters. Phones stay smooth through quality tiers.
2. **Main story with world-changing choices.** Over Act 1 the player leans toward one of three paths and then chooses:
   *serve the Crown* (royal knight / advisor), *overthrow it* (take the kingdom with the rebels), or *found your own
   kingdom* (claim land, build a settlement). The choice flips world-state flags: who controls towns, NPC attitudes,
   whether guards are friendly or hostile, and which enemies spawn.
3. **Reputation and fame.** Karma (good ↔ bad) plus fame; titles; bounties; they change prices, dialogue and who attacks you.
4. **Guilds.** Join the Adventurers' Guild, Smiths' Guild or the thieves (the Quiet Coin) — or found your own guild,
   recruit NPC members, rank them, send them on jobs.
5. **Relationships.** Every named NPC has affinity. Friends, romance, rivals, nemeses created by your actions; marriage;
   children or adoption; several households allowed.
6. **Monsters and companions.** Befriend, tame or hunt. Monsters can join you or live in your town/settlement. Animal
   companions (dog, horse mount, wolf…), with stats and levels; Soul Naming evolves them.
7. **World events.** Small and large: caravans, ambushes, festivals, rift incursions, plagues, weddings, thefts,
   migrations, drake sightings — scheduled by an event director that reads world state.
8. **Economy and careers.** Buy or build shops and run them (stock, prices, sales), hire workers; careers: adventurer,
   blacksmith (crafting minigame), merchant, farmer, guard; own houses.

## 2. What exists now (first playable region, Act 1)

| Area | Status |
|---|---|
| Region | ~1 km² heightfield (513² samples, 2 m), 4×4 streamed chunks with 2 LODs; river, Mirror Lake, forested hills (Whisperwood), northern mountain range + rim; walled town Lumina (guild hall, inn, smithy, market, houses, well, plaza), stables, Wren's farm + mill, Stonebrook Bridge, Old Watch ruin (bandit camp), Astral Rift gate, Highmarch plateau, Frostspire overlook. Day/night (1 day = 24 min), sun/moon/stars/clouds, rain, height fog, generated ambient sound. |
| Player | Third person orbit + first person (V / 👁), walk/run/sprint/jump, stamina, swimming, dodge roll with i-frames, block, fall damage, horse mount. Touch: floating joystick, right-side look, attack / guard (tap dodge, hold block) / jump / sprint / 3 skills / contextual interact. Desktop: WASD, pointer-lock mouse, LMB attack, RMB block, Q dodge, E interact, 1-3 skills, Tab menu, M map, J journal, I bag, H mount. |
| Creation | Name + 5 appearance presets (KayKit characters) → Awakening Chamber: 3 of 25 skills in 5 paths, live Versatile Reborn / Focused Hybrid bonus. |
| Skills | All 25 implemented with visible effects (see `js/skills.js`). Respec at Rank C with an Astral Ascent Rift Shard at the guild altar. |
| Combat | Enemy AI: patrol, aggro, chase, melee/ranged, telegraphed attacks, flee, leash, stun, surrender under a Binding Pact. Wolves, bandits (cutthroat, archer, armored brute), Vask the Red, rift wraiths/husks, wraith captain, the Hollow Warden boss (slam + orb volley + summons), spiders, stags, foxes; event foes (raiders, royal patrols, nemeses). Damage numbers, hit flashes, loot bags by rarity. |
| Quests | Awakened Arrival → Trouble on the East Road → The Astral Rift → The Sigil's Choice (Act 1 finale, 3 endings). Act 2 Chapter 1 "The Starless Whisper" (one intro quest per Act 1 path → Blighted Grove → Nyx the Beastcaller → Vaelgrim reveal). Side: Fever in the Lanes, Kael's Challenge. Journal, 📜 Codex, tracker, compass and map markers. |
| Demon Lord arc | Act 1 foreshadowing (4 lore notes, Mira/Dain hints, the Hollow Warden's dying words, the Sigil vision cutscene); Act 2 Ch1 playable on all three paths; corrupted monsters (cleanse → tame, or hunt); 3 demon shrines; blood-moon raids; Herald hunt director; demon envoy + dark alliance (Sovereign). See §4 and `js/demon.js`. |
| Saves | localStorage autosave every 20 s + on key events/pagehide; signed-in players also save to `aeth_saves` via `/api/aethelgard/save` (newest wins on load). |

## 3. Architecture

Everything lives in `/aethelgard/` and is served by `aethelgard-routes.js`. The existing 2D Isekai game (`/game`) is untouched.

```
aethelgard.html            page: UI kit, /game-touch.js, import map for the vendored three.js
aethelgard/
  content.js   DATA  (UMD) world layout, POIs, factions, NPCs, quests, dialogue trees, Act 1 endings, guilds, jobs,
                             careers, property, crops, settlement buildings, species, world events, titles
  rules.js     RULES (UMD) 25 skills, combo bonuses, ranks, XP/merit, items, shops, save sanitizer
  systems.js   SYSTEMS (UMD, pure functions over the save state S): dialogue condition/effect DSL, quests,
                             reputation, relationships/family, guilds, companions, event director, economy,
                             Act 1 endings, settlement
  js/engine.js    renderer, quality tiers, post (bloom, GTAO, grade), sky shader, day/night, fog patch, rain, audio
  js/assets.js    glTF/texture loading with real progress, skinned clones, instancing parts
  js/terrain.js   heightfield, splat PBR ground shader, chunks + LOD, water shader, grass, vegetation scatter, map
  js/world.js     places built from CC0 models, colliders (circles + rotated boxes, spatial hash), platforms, interactables, dungeon
  js/actors.js    animated actors (shared KayKit rig), player controller, camera rig (orbit / first person / collision; foliage, trunks and rocks between the camera and the hero or at the lens dissolve with an ordered dither, grass at the lens shrinks away)
  js/input.js     keyboard/mouse + multi-touch controls
  js/combat.js    enemies + AI, player combo, damage rules, projectiles, loot, companions, particles, damage numbers
  js/skills.js    the 25 skills
  js/ui.js        title, creation, Awakening Chamber, HUD, compass, dialogue, menu tabs (incl. 📜 Codex), shops, forge, farm, house, settlement
  js/demon.js     the Demon Lord arc in 3D: lore notes, cutscenes, Blighted Grove + shrines, corruption/cleanse/tame, Nyx boss AI,
                  blood moon waves + sky grade, Herald hunts, envoy alliance imps (rules in systems.js, data in content.js)
  js/main.js      boot, loop, spawns, interactions, events, time, saving, test hooks (window.Aeth)
  assets/         CC0 models + textures (see assets/LICENSES.md and /aethelgard/credits)
  vendor/         three.js r170 (MIT) + the addons used
```

**Data first.** New content is data: add an NPC to `NPCS`, a dialogue tree to `DIALOGUE`, a quest to `QUESTS`
(objective types `talk | kill | reach | flag | boss | item`), an event to `EVENTS` (where/when/cond/weight/cooldown), a
job to `GUILD_JOBS`, a building to `SETTLEMENT_BUILDINGS`. Code only changes for a new *kind* of thing.

**Dialogue DSL** (`systems.js`). Conditions joined with `&`, `!` negates: `quest:id`, `quest:id=N`, `done:id`, `flag:x`,
`world:k` / `world:k=v`, `aff:npc>=N`, `rel:npc=partner`, `karma<=N`, `fame>=N`, `gold>=N`, `bounty>0`, `item:id>=N`,
`guild:id`, `ownguild`, `own:prop`, `house`, `companion:species`, `path:crown>=N`, `rank>=D`, `skill:id`, `ending`,
`outlaw`, `nemesis`. Effects joined with `|`: `quest:id=N|+1|done`, `flag:x`, `aff:npc±N`, `karma±N`, `fame±N`,
`merit±N`, `gold±N`, `path:x±N`, `give:id*n`, `take:id*n`, `join:guild`, `career:x`, `buy:prop`, `romance:npc`,
`adopt:npc`, `recruit:npc`, `pet:species`, `ending:id`, `rest`, `paybounty`, `open:shop:x|guild|forge|business|farm|recruits`, `duel:npc`.

**World state** lives in `S.world` (who controls Lumina, faction attitudes, Act flags) and drives spawns (`spawnWorld`),
NPC placement (`refreshNpcs`), guard type and hostility (`factionHostile`), and event eligibility.

**Save.** One JSON document per player (`S`), cleaned by `AethRules.sanitizeSave` on both ends: strict schema for the
core, bounded generic cleaning for the systems sections. Table `aeth_saves(user_id PK, data JSONB, updated_at)`,
64 KB cap, 120 saves / 10 min rate limit, included in account data export and account deletion.

**Performance.** Quality auto-pick (phones: Low or Medium; desktop: High). DPR cap 1.5 on phones. Low: no shadows, no
post, no grass, fewer tree species and 45% density, 32-segment chunks, no HDRI. Medium: 1024 shadow map, bloom, grass
2.6k. High: 2048 shadows, GTAO, grass 7k. One shadow-casting sun with a ±34 m frustum that follows the player. Vegetation
is instanced per chunk and hidden past the view distance; terrain chunks swap LOD at 90 m; fog hides the far plane.
Time and weather change lighting, env-map intensity, fog and exposure instead of adding lights (max 6 point lights).

## 3b. Art direction: anime / cel look (art pass, 2027-01-01)

Target: a bright, painterly anime open world (original art, no borrowed characters or names).

- **Toon lighting** (`engine.js` `patchToon`): every standard material's direct light goes through a 3-band ramp with a soft
  terminator and a lavender shadow band; specular only on the lit side. Characters, creatures and weapons opt into a rim
  light (`#define TOON_RIM`). Shared uniforms (`TOONU`) shift shade/rim colours with dusk, night and the blood moon.
- **Outlines**: inverted-hull ink lines on every skinned actor (heroes, skeletons, animals; pixel width, thinning with
  distance) + a depth-edge post pass for props and the world. Medium/High only; Low draws neither.
- **Heroes** (`actors.js` HERO_LOOKS, `tools/build-heroes.mjs`): Quaternius Universal Base Characters heads + Modular
  Outfits (Knight, Peasant, Ranger, Wizard) baked to one skinned mesh + one atlas per outfit, with a Low-tier LOD. Looks
  choose outfit, optional hood/pauldron/scarf, hairstyle and hair colour (anime palette), outfit tint; NPCs can override via
  `look` in content.js. Animations: Universal Animation Library 1+2 (aliased to the KayKit clip names the game uses). The
  equipped weapon is drawn in the right hand (KayKit weapon meshes); Vanguard carries a shield, Nightblade a second knife.
- **Sky**: 3-stop painted gradient with a luminous horizon band, sun glow, cel-shaded cumulus with silver linings, cirrus,
  twinkling stars and a faint star band; blood moon still turns sky, clouds, fog and grade red.
- **World**: painted terrain palette (texture luminance only, noisy hand-painted layer borders, meadow flowers), up-normal
  toon grass with per-clump colour variation and gusting wind, vivid foliage with crown-spherized normals and (Medium/High)
  alpha-cut leaf cards, stylized water (banded colour, caustic lines, glints, crisp animated foam), soft blue-lavender haze.
- **Post** (Medium/High): bloom tuned for emissives, grade toward a vibrant palette (soft S-curve, lavender shadows, warm
  highlights, teal foliage); High adds screen-space god rays from the sun.

## 4. Story

### Setting
The Kingdom of Aethelgard. Queen Seraphine has not been seen in a year; her Regent, **Lord Corvin Ashmark**, rules in
her name. Astral Rifts tear open across the land and the stars "spit out" **the Reborn** — people who wake in the
Awakening Chamber with three gifts. In Lumina, a walled market town on the East Road, the Reborn register with the
Adventurers' Guild.

### Act 1 — The Sigil (playable)
1. **Awakened Arrival.** Register with Mira Vale at the guild; Borin Ashfoot forges your first blade. (Choices lean Crown/Accord.)
2. **Trouble on the East Road.** Wolves in the Whisperwood; the Red Hand bandits at the Old Watch ruin. Vask the Red is
   fought under a Binding Pact and yields: *jail him* (Crown), *recruit him* (Sovereign), or *let him go*. He hands over a
   letter: the bandits were paid in the Regent's sealed purses. Mira asks what to do with it (Accord / Crown / Sovereign).
3. **The Astral Rift.** The rift gate in the northern foothills; rift husks and wraiths; the Wraith Captain carries the
   Rift Seal Key; a hidden cache for Rift Sight; the **Hollow Warden** guards the **Aethel Sigil** — a relic that lets
   its bearer claim a throne.
4. **The Sigil's Choice** — three endings of the act:
   * **Crown — Knight-Warden of Lumina.** Give the Sigil to Captain Dain Harrow for the Queen. Lumina stays royal,
     guards are friendly, the Ember Accord turns hostile and its raiders hunt you on the roads.
   * **Ember Accord — Ember of the Uprising.** Give it to Rhea Thorn. Lumina falls to the Accord (Accord sentries at the
     gates, Dain gone), the Crown turns hostile, royal patrols hunt you.
   * **Sovereign — Sovereign of Highmarch.** Keep it and claim the Highmarch plateau across the river; both factions are
     wary; build your settlement (hall, houses, forge, well, watchtower, beast pens), recruit residents (NPCs, monsters);
     claim jumpers raid until you build a watchtower.
   Side threads: Envoy Lysander (the Regent's bribe), Iris's lane fever, Kael's duel, the Quiet Coin's trial.

### The Demon Lord — Vaelgrim, the Starless King (owner-approved lore, 2027-01-01)
A thousand years ago **Vaelgrim** was the **first Reborn**. He woke in Aethelgard, closed the first great rift and saved the
kingdom. The Crown, afraid of what he could become, betrayed him and **sealed him beyond the stars with the Aethel Sigil**.
A thousand years of hatred made him the Demon Lord.
* **The Astral Rifts are cracks in his seal.** The seal defends itself by pulling souls from other worlds to stand against
  him — that is why the Reborn (the player) wake in Aethelgard.
* **The Hollow Warden** (Act 1 boss) was one of the seal's last guardians; its dying words name "the first of you".
* **The Regent's pact.** Regent Corvin Ashmark bargained with Vaelgrim: Queen Seraphine's health for the throne. The black
  star on the Queen's hand is the Starless King's seal.

**The Five Heralds** — one per Awakening path (data: `HERALDS` in content.js; codex entries `h_*`):

| Herald | Path | Role | Where fought | Status |
|---|---|---|---|---|
| **Nyx the Beastcaller** | Command | corrupts monsters into thralls; befriended beasts can free them | the Blighted Grove, Whisperwood — Act 2 Ch1 | **playable** |
| **Gorrun Ironmaw** | Martial | giant who hunts high-fame Reborn | his hunters ambush you after Ch1 (fame-scaled); the giant on the Frostspire pass — Act 2 Ch2 "The Iron Hunt" | hunters playable, boss outlined |
| **Ysolde of Ash** | Arcane | rift fire; leads the blood-moon raids | watches the 3rd blood-moon wave (drake flyover); fought in the burning sky above the Astral Rift — Act 2 Ch3 "Ash and Moonfire" | outlined |
| **Sereth the Veiled** | Stealth | a spy in every court; behind the Queen's poisoning | the court of Valehaven — Act 2 Ch4 "The Veiled Court" | outlined |
| **Obol the Chain-Merchant** | Economy | buys souls with gold, black markets, tempts shop owners (yours) | the black market under Lumina's lanes — Act 2 Ch5 "Chains of Gold" | outlined |

### Act 1 foreshadowing (playable)
Lore notes (📜 Codex): the **Guild Registry** by Mira's desk (first line scratched out, one letter "V"), a **scorched page** at
the Old Watch ruin, the **Warden's Tablet** in the Rift antechamber and the **star-chart mural** on the arena wall. Mira ("Who
was the first Reborn?") and Dain ("Why do the Reborn keep coming?") hint at the Starless King. Killing the Hollow Warden plays
its dying words; picking up the Aethel Sigil plays the **Sigil vision** (the first Reborn chained and cast beyond the stars).

### Act 2 — The Starless Whisper (restructured around the Demon Lord)
**Chapter 1 — The Starless Whisper (playable on all three paths).** Starts right after the Act 1 ending (and on load for
older saves). Each path has its own intro quest; all three converge on the reveal of the Regent's pact:
* **Crown — "The Queen's Curse".** Dain: the Queen is alive but cursed. Iris recognises rift-blight and gives Purifying Dew.
  Curing her exposes Ashmark's seal under the black star → the pact. (Reward: The Regent's Pact document.)
* **Ember Accord — "Ashes of the Pact".** Rhea's scouts found a Regent's courier praying to "the King beyond the stars":
  ambush him at the Old Watch (pact-sworn guards; no Crown bounty), read the letters, then **choose**: strike the Crown while
  it is exposed (`world.accord_focus=crown`) or fight the demons first (`=demons`, +karma).
* **Sovereign — "A Starless Envoy".** Murmur, Envoy of the Starless King, appears at Highmarch and offers an alliance:
  **accept** (karma −20, +fame, +300 gold, a Starless Imp in the pens, imps idling at Highmarch, the **Starless Spire**
  building unlocked, title *Starless Ally*; blood moons spare Highmarch but Lumina burns) or **refuse** (+karma). Either way
  he reveals the Regent's pact.
* **Converge — "The Starless Whisper".** Tell Mira → the **Blighted Grove** appears on the map (Whisperwood, 48,−128) →
  cleanse, tame or slay 3 corrupted beasts → **Nyx the Beastcaller** (3 phases: thrall calls; at 66% a thorn veil that
  cuts damage to 35% while thralls live — if you have a befriended beast you choose **free the thralls** (cleansed and
  tamable, veil shatters, she staggers, +karma) or **cut them down** (they enrage, +fame); at 33% Moonhowl slams + orb
  volleys) → Beastcaller's Thorn (Herald trophy) → Mira tells **Vaelgrim's origin** (cutscene) → reward **Heart of the
  Untamed** (skill synergy: companions +25% damage, Soul Naming / cleansing under 65% health, Dread Aura drains half).
  Title *Herald-Slayer*. Herald codex unlocked for all five.

**Chapters 2–5 (outlined).** One per remaining Herald, in any order after Ch1 (world state decides the opener):
* **Ch2 The Iron Hunt** — Gorrun's hunts escalate with fame; the Frostspire pass duel (grapple/stagger mechanics, Martial).
* **Ch3 Ash and Moonfire** — Ysolde leads a blood moon on every town you protect at once; the Rift-born drake (Dragon.glb)
  is her mount; fight in the sky above the Astral Rift (Arcane).
* **Ch4 The Veiled Court** — Valehaven (new region): expose Sereth in the court; Crown path — Lord Protector duties; Accord
  path — infiltration (Stealth).
* **Ch5 Chains of Gold** — Obol's black market under Lumina; he tries to buy your shop and your guild members (Economy).
* Path threads continue: Crown — the cured Queen's council vs Ashmark's trial; Accord — march on the Crown or hold the line
  against demons; Sovereign — the dark alliance grows (more demon buildings, imp units) or the refused envoy's revenge.
* All paths: rift incursions escalate; Soul-Named companions can evolve a second time.

### Act 3 — The Throne of Stars (outline)
When the five Heralds have fallen (or been turned), the rifts converge on the capital's old observatory: the **Throne of
Stars**, where the seal is thinnest. Whoever holds the Aethel Sigil decides how it ends (data: `ACT3_ENDINGS`):
1. **Reseal him — "The New Warden".** Seal Vaelgrim again and take the Hollow Warden's place as the seal's guardian. The rifts
   quiet; Reborn still wake, now to serve under you.
2. **Slay him for good — "Starfall".** The hardest fight in the game (phases per Herald path you defeated). The rifts close
   forever and no more Reborn come.
3. **Redeem him — "The First Returns".** Hear his story, prove the kingdom can change (karma, the Queen cured, the Crown's old
   crime confessed, Herald thralls freed) → he becomes your ally.
4. **Take his throne — "The Starless Throne".** Become the new Demon Lord; your karma decides what kind: a Dread Guardian who
   keeps the rifts shut by fear (good name) or a tyrant of the night sky (bad name).
Endings also read your Act 1 path (Crown: Lord Protector / Accord: council republic / Sovereign: your kingdom) and change
the world map for post-game free play (town control, guard factions, events).

### Demon Lord world systems (playable)
* **Corrupted monsters** — purple-black emissive + a ground aura ring, +40% HP, +20% damage. **Cleanse** a weakened beast
  with Purifying Dew (under 50%; Tobin sells it, Iris gives two), Soul Naming (cleanses and binds in one) or Dread Aura
  (breaks the hold by fear under 30%) → it turns cyan and can be **tamed** (walk up: "Tame") or left to return to the wild;
  or **hunt** it for Umbral Ichor. Corrupted wolves/spiders roam the Whisperwood once the pact is exposed; a "Corrupted Pack"
  event too.
* **Blood moons** — event (night, after the pact): red sky, red moon, red-tinted fog and grade; three waves (Starless Imps,
  corrupted wolves, an Ash Wraith + Ysolde's drake flyover) on the town you own/protect (Lumina, or Highmarch for a
  Sovereign). Clear all three → +80 gold, fame, karma; dawn first → the town pays (shopkeeper affinity / your stall's till).
* **Demon shrines** — Shrine of the Hollow Star (Hollow Fury +25% damage), Ashen Shrine (Ashskin −30% damage taken), Shrine
  of Chains (Chain Hunger: heal 8% of damage dealt); each lasts a day, costs karma −8/−10 and affinity with named NPCs,
  recharges after two days. Map markers appear once Act 2 starts.
* **Herald hunt director** — after Ch1, each wild hour rolls `clamp((fame−15)/300, 0, 15%)`; the event director's
  herald-hunt weight also scales with fame. Ironmaw Hunters ambush you; Gorrun himself is stubbed for Ch2.
* **Codex** (Tab → 📜): the Demon Lord, the Five Heralds roster (path, where fought, status), lore, active boons, raid record.
* State: `S.demon` (`codex`, `ch1`, `heralds`, `buffs`, `shrines`, `bm`, `raids`, `cleansed`, `hunted`, `dead`) — a system
  key in the save sanitizer.

## 5. Systems: playable vs framework

| System | Playable now | Framework, needs content/UI depth |
|---|---|---|
| Reputation | karma, fame, titles, bounties (crimes: seen lockpicking, killing crown), price multiplier, hostile guards, pay bounty with Dain | jail, guard arrest dialogue, regional renown |
| Guilds | join Adventurers (Mira), Smiths (Borin, 40 g), Quiet Coin (Sable's trial chest); found your own (Rank D + 500 g), recruit at the inn, ranks, timed jobs with success/risk/loot | guild hall building, guild quests, rival guilds |
| Relationships | affinity for every named NPC, gifts with likes, romance (5 romanceable), marriage (Silver Band + house), start a family (child after 3 days, fade to black), adopt Nell or from the orphanage, several households in several houses, rivals/nemeses who send hired blades | per-NPC personal quests, schedules, spouse dialogue variety, children growing up |
| Companions | Soul Naming (weaken → bind, costs max mana, evolves after 5 wins), feeding to tame fox/stag, buy hound/horse, follow + fight, homes (party/town/settlement), horse mount | companion gear, skill trees, second evolution, monster residents shown in town |
| Events | caravan (trade), ambush, pickpocket chase, Lantern Festival (discounts + fireworks), wedding, stag migration, rift incursion, lane fever (starts a quest), drake flyover, Accord raids, royal patrols, nemesis | multi-stage large events (sieges, plagues spreading between towns) |
| Economy | stall purchase, stock + prices, hourly sales sim with price sensitivity, clerk wages, till; farm plot plant/harvest; forge minigame (quality → rarity); houses; guard wages; merchant/fence pricing with Appraiser's Eye | buying full shops, hiring several workers, supply/demand per town, crafting recipes beyond the forge |
| Story | Act 1 with 3 endings; Act 2 Chapter 1 "The Starless Whisper" on all three paths (Regent's pact reveal, Nyx fight, Vaelgrim reveal) | Act 2 Chapters 2–5 (four Heralds), Act 3 Throne of Stars (4 endings) — outlined above |
| Demon Lord systems | corrupted monsters (cleanse → tame / hunt), demon shrines, blood-moon raids, Herald hunts, dark alliance (imps, Starless Spire), codex | Gorrun boss, Ysolde-led multi-town blood moons, demon units fighting for an allied realm |

## 6. Next steps to grow the world
1. Act 2 Chapters 2–5 (one Herald each) in `content.js` + `js/demon.js` (`bossAI` per Herald), then the capital region as a second heightfield region
   streamed from the east edge (`Terrain` already works on any `WORLD` bounds; make regions a list).
2. Interiors: swap the house/inn menus for small interior scenes like the dungeon (same `setIndoor` path).
3. More enemy kinds via `ENEMY` data (spiders' nest, rift drake boss using a CC0 dragon), elite variants, day/night spawns.
4. Level streaming of assets per region (load dungeon/animal models lazily to cut first load on phones).
5. NPC schedules (inn at night, market by day) driven by `engine.time`.
6. Dynamic resolution on phones (drop DPR when frame time > 22 ms).
