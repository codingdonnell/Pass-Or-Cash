# Pass or Cash game UI kit

Shared "premium mobile RPG" presentation for every game: `/game/ui-kit.css` + `/game/ui-kit.js` (window.UIKit).
Glassy neon purple / pink / cyan, self-hosted OFL fonts (Exo 2 display, Nunito UI), no images required.
Isekai (`/game`) is the first adopter; `game/isekai-polish.css` shows how a game layers its own layout on top.

## Adopt it in a game page
```html
<link rel="stylesheet" href="/game/ui-kit.css">
<script src="/game/ui-kit.js"></script>
<script>UIKit.init({ key: 'farm' });</script>   <!-- settings saved as farm_mute / farm_music / farm_haptics -->
```
Both files are served by game-routes.js (add them to a page's own static list if it is served elsewhere).

## CSS pieces (all prefixed `uik-`)
| Class | What |
|---|---|
| `uik-splash` (via `UIKit.mountSplash`) | animated branded loading screen: aurora, sigil, logo, progress bar, rotating tips |
| `uik-logo` + `data-text` | gradient display logo with a light sweep |
| `uik-hero` | big glossy pulsing "Tap to Start" button |
| `uik-btn` (`.primary`, `.gold`) | glossy buttons |
| `uik-icon-btn` | round HUD icon button |
| `uik-glass`, `uik-neon-edge` | glass panel, neon gradient border |
| `uik-pill` (`.gem`) | currency pill (pair with `UIKit.icon('coin')`) |
| `uik-bar` > `uik-ghost` + `uik-fill` + `uik-bar-t` | HP/XP bar with delayed damage ghost, low-HP pulse, heal flash |
| `uik-badge` | red-dot notification badge (empty = dot, text = count) |
| `uik-tabs` | segmented tab strip (`button.on`) |
| `uik-card r-common…r-legendary` | rarity-coloured card with shimmer on epic+ |
| `--r-common … --r-mythic` | rarity colour tokens |

## JS helpers
`UIKit.sfx(name)` (tap click confirm back open close whoosh hit crit hurt heal skill ready coin loot levelup reward error),
`UIKit.music(true)` (generated ambient loop), `setMuted / setMusic / setHaptics`, `UIKit.haptic(kind)`,
`UIKit.icon(name)` (quests bag armory craft party home market land law more chat coin gem sound mute music close check star
compass sword shield heart bolt settings vibrate), `UIKit.bar(el, fraction, text)`, `UIKit.count(el, n)`,
`UIKit.banner(text, { icon, kind })`, `UIKit.reward({ title, text, items, button, ms })`, `UIKit.celebrate({ title, sub })`,
`UIKit.reduce` / `UIKit.motion` (0 when the player prefers reduced motion: scale shakes and flashes by it).

Rules: in-game currency only. The kit has no purchase, token or payment helpers on purpose.
Performance: do not put `backdrop-filter` on elements that sit over a canvas redrawn every frame.
