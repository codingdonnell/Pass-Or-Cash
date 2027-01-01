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
| Quests | Awakened Arrival → Trouble on the East Road → The Astral Rift → The Sigil's Choice (Act 1 finale, 3 endings). Side: Fever in the Lanes, Kael's Challenge. Journal, tracker, compass and map markers. |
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
  js/actors.js    animated actors (shared KayKit rig), player controller, camera rig (orbit / first person / collision)
  js/input.js     keyboard/mouse + multi-touch controls
  js/combat.js    enemies + AI, player combo, damage rules, projectiles, loot, companions, particles, damage numbers
  js/skills.js    the 25 skills
  js/ui.js        title, creation, Awakening Chamber, HUD, compass, dialogue, menu tabs, shops, forge, farm, house, settlement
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

### Act 2 — The Regent's Answer (outline)
* **Crown path:** the Queen is found alive but poisoned; as Knight-Warden you escort royal physicians, expose Ashmark's
  alchemist, and lead Lumina's defense against an Accord siege. New region: the capital, **Valehaven**, and its court.
  Advisor role unlocks council choices (taxes, amnesty for rebels) that shift town prosperity and karma.
* **Accord path:** holding Lumina means feeding it: supply runs past royal patrols, choosing between Rhea's radicals and
  moderate guildmasters; the Regent hires Rift-binders. New region: **the Ashen March** (burned farmland, refugee camps).
* **Sovereign path:** your realm grows (prosperity tiers unlock more plots and a second town); both Crown and Accord
  send envoys — alliances, marriage pacts between houses (all-ages, political), or war. New region: **the Highmarch
  highlands**, drake country.
* All paths: the **drake** seen in Act 1 events is a Rift-born dragon; rift incursions escalate; Soul-Named companions
  can evolve a second time.

### Act 3 — The Throne of Stars (outline)
The rifts converge on the capital's old observatory. Whoever holds the Sigil can close them — or rule through them.
Endings branch on path × karma × who you saved: Queen restored with you as Lord Protector; a council republic from
the Accord; a new kingdom under your banner; or darker endings for outlaws (the Sigil's "tyrant" ending). Each ending
changes the world map for post-game free play (town control, guard factions, events).

## 5. Systems: playable vs framework

| System | Playable now | Framework, needs content/UI depth |
|---|---|---|
| Reputation | karma, fame, titles, bounties (crimes: seen lockpicking, killing crown), price multiplier, hostile guards, pay bounty with Dain | jail, guard arrest dialogue, regional renown |
| Guilds | join Adventurers (Mira), Smiths (Borin, 40 g), Quiet Coin (Sable's trial chest); found your own (Rank D + 500 g), recruit at the inn, ranks, timed jobs with success/risk/loot | guild hall building, guild quests, rival guilds |
| Relationships | affinity for every named NPC, gifts with likes, romance (5 romanceable), marriage (Silver Band + house), start a family (child after 3 days, fade to black), adopt Nell or from the orphanage, several households in several houses, rivals/nemeses who send hired blades | per-NPC personal quests, schedules, spouse dialogue variety, children growing up |
| Companions | Soul Naming (weaken → bind, costs max mana, evolves after 5 wins), feeding to tame fox/stag, buy hound/horse, follow + fight, homes (party/town/settlement), horse mount | companion gear, skill trees, second evolution, monster residents shown in town |
| Events | caravan (trade), ambush, pickpocket chase, Lantern Festival (discounts + fireworks), wedding, stag migration, rift incursion, lane fever (starts a quest), drake flyover, Accord raids, royal patrols, nemesis | multi-stage large events (sieges, plagues spreading between towns) |
| Economy | stall purchase, stock + prices, hourly sales sim with price sensitivity, clerk wages, till; farm plot plant/harvest; forge minigame (quality → rarity); houses; guard wages; merchant/fence pricing with Appraiser's Eye | buying full shops, hiring several workers, supply/demand per town, crafting recipes beyond the forge |
| Story | Act 1 fully written with 3 endings that change town control, guards, spawns and Highmarch | Acts 2–3 (outlined above) |

## 6. Next steps to grow the world
1. Act 2 content in `content.js` (new NPCs, dialogue, quests) + the capital region as a second heightfield region
   streamed from the east edge (`Terrain` already works on any `WORLD` bounds; make regions a list).
2. Interiors: swap the house/inn menus for small interior scenes like the dungeon (same `setIndoor` path).
3. More enemy kinds via `ENEMY` data (spiders' nest, rift drake boss using a CC0 dragon), elite variants, day/night spawns.
4. Level streaming of assets per region (load dungeon/animal models lazily to cut first load on phones).
5. NPC schedules (inn at night, market by day) driven by `engine.time`.
6. Dynamic resolution on phones (drop DPR when frame time > 22 ms).
