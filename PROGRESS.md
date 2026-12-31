# Isekai mini-MMO — progress (branch `isekai`)

Rebased onto main 9455a19 (wave 3). Not merged, not deployed. Owner approved adding it to the site once merge-ready.

## Done (first release)
- **Assets** (vendored, no CDN, ~700 KB total): PixiJS 7.4.2 (MIT, `game/vendor`), Kenney Tiny Town + Tiny Dungeon (CC0), goblin recolor, Hark-generated anime origin portraits + title key art (original). Credits at `/game/credits`.
- **game/data.js** (shared server/browser): 8 origins (weighted roll), 12 Major Skills × 3 evolution tiers, 13 hidden Unique Skills (7 three-skill sets + 6 two-skill resonances), 9 modern-knowledge blueprints (bandage, lantern, potion, soap, water filter, compass, mayonnaise, crossbow, bicycle) with real effects, 7 monsters + Wandering Swordsman + raid boss Forest Titan Gorgath, Lumina Town hub (4 NPCs, 8 property plots) + Whispering Forest, 8 daily quest types, 4 world events + 3 personal encounters.
- **game/logic.js**: pure rules (origin roll, 3-skill validation, tiers, uniques, stats, XP/levels/rank evolution F→E→D→C at 10/20/30, crafting, prices, daily quests, token caps, movement step/validation, damage).
- **game/store.js**: tables (CREATE IF NOT EXISTS) `game_characters`, `game_inventory` (bag + home storage), `game_blueprints`, `game_rewards`, `game_plots`. Origin roll + one reroll, create (name + 3 locked skills), save, reward tokens (non-cashable `reward_halves` + ledger `game_reward`, max 5/quest, 15/day/player, free or paid join required), property buy/rent/evict-at-term-end/sweep.
- **game-server.js**: `/game-ws` (dispatches upgrades before the app's `/ws`), server-authoritative 10 Hz, inputs only (speed/dt clamped, teleports ignored), instances capped at 50, monster AI (aggro/chase/leash/wander), raid boss with telegraphed stomp + scaled HP + 10-min respawn, skills with server cooldowns, pets/summons, Copy, parties of 4 (shared XP), zone + party chat with rate limits, gathering/shop/craft/bench proximity checks, Slime absorb, daily quests auto-reward, random events (caravan, festival +50% XP, stampede, meteor shower; personal lost traveler, NPC duel, hidden chest), property (gold only, owner credited, home = storage + crafting bench + respawn point), save every 20 s + on level/craft/disconnect, one session per character, 40 msg/s bucket.
- **game-routes.js**: `/game`, `/game/credits`, static game files, `/api/game/state|roll|reroll|create`, `/api/game/rank/:username`.
- **Client** (`game.html`, `game/client.js`, `game/game.css`): truck-horn intro → "Welcome, Otherworlder." System window → origin card flip + one reroll → pick exactly 3 skills (combo hint) → world. PixiJS WebGL: baked tile maps, half-res light map (day/night cycle, player/lantern/NPC/portal/skill lights), additive particles (skills, level-up pillar, rank evolution, loot), screen shake, hit flash + squash, damage numbers, drifting cloud shadows, fireflies/leaves/petals/confetti, smooth camera, interpolation + own-movement prediction. Glass HUD (portrait, rank chip, HP/XP, gold, tokens today), minimap + compass arrow, animated System pop-ups (typewriter), event banner, chat bubbles, panels (quests, bag/home storage, crafting, shop/caravan, property, party, menu). Phone joystick + skill buttons + interact button; desktop WASD/click, 1-3, Space, R, E, Enter.
- **Site hooks**: server.js +4 lines, pop.js +1 line (loads `game/nav.js`: 🎮 Isekai in header nav/phone menu + rank badge on `/u/:name`). Rank-evolution bell notices use the existing `challenge` notification type.
- **Tests**: `game/tests/game.test.js` (18 server checks), `game/tests/ui.test.js` (phone 390×844 Playwright, 13 checks, 16 screenshots + `shots/montage-game.png`). Run with `NODE_PATH=<node_modules with pg-mem, playwright, qrcode>`.

## Not built yet / next
- Ranks beyond C (B, A, S) and level cap above 39; more zones/dungeons; more raid bosses.
- Audio (music + SFX).
- Wallet history label for ledger kind `game_reward` (shows the raw kind; one line in wallet.js).
- Real-time trading between players, auction house, guilds.
- Admin tools for the game (ban from game, reset character); game uses the site's account bans.
- Animated multi-frame sprites (current sprites are single-frame with tweened hop/squash/breathe).
- Horizontal scaling: world state is in one Node process (fine for Render free; instances are in-memory).
