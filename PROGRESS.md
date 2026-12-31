# Isekai mini-MMO — progress (branch `isekai`)

Branch from main d55e069. Not merged, not deployed.

## Done
- [x] Branch + vendored assets: PixiJS 7.4.2 (MIT, game/vendor), Kenney Tiny Town + Tiny Dungeon (CC0), Hark-generated anime origin portraits + key art (owned, no third-party license)

- [x] game/data.js: 8 origins, 12 skills (3 tiers), 13 hidden uniques, 9 blueprints, monsters + raid boss, town + forest maps, daily quests, events, plots
- [x] game/logic.js (pure rules) + game/store.js (tables game_characters, game_inventory, game_blueprints, game_rewards, game_plots)
- [x] game-server.js: /game-ws (routes upgrade before the app's /ws), 10 Hz authoritative, instances cap 50, monsters AI, raid boss, parties of 4, chat, random events, property, rate limits
- [x] game-routes.js (/game, /game/credits, /api/game/state|roll|reroll|create|rank/:username); server.js +3 lines, pop.js +1 line
- [x] Server tests: game/tests/game.test.js (18 passing)

## Todo
- [ ] game.html client (PixiJS WebGL, lighting, particles, UI)
- [x] Random events + Property (server side)
- [x] Nav entry + profile rank badge (game/nav.js)
- [ ] Tests + Playwright phone screenshots + montage
