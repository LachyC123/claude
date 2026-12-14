# NIGHT SORT

An original two-a-side arcade sport, played on the floor of a mail sorting hall after the last van has gone. Day shift against night shift. You throw a parcel into slots in the end walls, and you're allowed to flatten anyone.

Open `index.html` through any static server (`npx serve .` or `python3 -m http.server`) and press PLAY. No build step. Three.js is vendored in `vendor/`.

## The rules

- **Slots.** Each end wall has a wide **floor slot** worth 1 point and a small **First Class** slot up high worth 2. First to 7 points, or the most points when the clock runs out. A tie goes to sudden death.
- **Heavy parcel.** Carrying the parcel slows you a little and drains stamina. You'll have to pass.
- **Belts.** Two conveyor belts run the length of the floor in opposite directions. They carry players and the parcel. A tackle thrown while riding one with the flow is a STAMP. Every 45 seconds an alarm sounds and the belts reverse.
- **No loitering.** Stand in your own sorting bay (the hatched semicircle) for more than about 2.5 seconds and you get moved on. Nobody can park in front of the slot.
- **Postage meter.** Steals, STAMPs, blocks, jukes and completed passes fill your team's meter. When it's full, your next drive is **REGISTERED**: a red-hot shot that knocks over anyone standing in its way.

## Tackling

| Move | How | What it does |
| --- | --- | --- |
| Bump | TACKLE | Short shoulder charge. Legal on anyone, ball or not. Hit a carrier and the parcel pops loose. |
| Dive | TACKLE while sprinting | Long reach, but you end up on the floor and can't tackle for a moment. |
| STAMP | Dive into a carrier from behind, or tackle while riding a belt | Big hit: the sound drops out, the hit lands, slow-mo, envelopes everywhere. |
| Spin | TACKLE while carrying | Tackles that land during the spin miss. The tackler stumbles: JUKED. |
| Brace | Face a bumping defender | A carrier squared up to a bump fends it off. Dives and hits from the side or behind still strip the ball. |
| Hold on | Automatic | For a moment after you gain the parcel, tackles bounce off (your ring flashes white). |

## Shots

| Shot | How |
| --- | --- |
| Drive | Hold SHOOT to charge, release. Charged drives are too fast to catch and can only be blocked with a body. |
| Bender | Hold up or down (across the goal) as you release. It swings out and curls back in around a blocker. |
| Airmail | LOB. A short wind-up, then a lob at the First Class slot. Accurate up close, a gamble from far out. |
| Express | Press SHOOT while a pass is on its way to you. You shoot first time, faster than any other shot. |
| Registered | Any drive with a full postage meter. |

**Swap** (pneumatic tube): you and your teammate trade places instantly, parcel and all. Seven-second cooldown shared by the team.

## Controls

|  | Keyboard A | Keyboard B | Gamepad |
| --- | --- | --- | --- |
| Move | WASD | Arrows | Left stick |
| Sprint | Shift | Right Ctrl / Num + | RT / R1 |
| Pass (hold = lob pass; no ball = call for it) | J | Num 1 / , | A |
| Shoot (hold to charge; no ball = arm Express) | K | Num 2 / . | X |
| Airmail lob shot | I | Num 5 / ; | Y |
| Tackle / Spin | L | Num 3 / / | B |
| Swap | Space | Num 0 / ' | LB |
| Pause | Esc / Enter | | Start |

In the **Clock In** lobby, any device presses an action button to join and left/right to pick a side. CPU workers fill the empty spots. That covers 1 player with a CPU teammate, 2-player co-op or head-to-head, and up to 4 players with gamepads. Touch controls appear on phones.

The menu runs a live CPU-vs-CPU match in the background.

## Code

| File | What's in it |
| --- | --- |
| `src/match.js` | Rules, shots, passing, tackle resolution, swaps, scoring, camera, hit-stop and slow-mo |
| `src/ai.js` | CPU workers: roles (carry, support, press, guard, chase, cover, block), spin reads, three difficulty levels |
| `src/player.js` | Movement, stamina, state machine (bump, dive, slide, down, spin, stumble, tube…) |
| `src/ball.js` | Parcel physics, curve, belt drag, slot detection |
| `src/model.js` | Built-in low-poly worker with procedural animation |
| `src/tripo.js` | Loader for a rigged Tripo3D character (see below) |
| `src/arena.js` | The sorting hall: belts, slots, signage, wall fans, catwalk crowd |
| `src/render.js` | Low-res render target, dithering and 5-bit colour ("console filter", can be switched off) |
| `src/fx.js` | Envelope bursts, sparks, dust, rings, ball trails, tube effect |
| `src/audio.js` | All SFX synthesized in WebAudio, including the silence-before-the-hit beat; optional announcer clips |
| `src/input.js` | Keyboard A/B, up to 4 gamepads, touch stick and buttons |

### Tripo character

A character was generated, rigged and animated in Tripo Studio (idle, run, baseball pitch used as the throw, victory celebration) and exported as `athlete.glb` (export id `01a27578-4727-7ab7-b7f5-36c5f496c784`). Save it to `assets/models/athlete.glb` and the game uses it for every player, tinted per team with a team bib. Dives, falls and spins are layered on top as whole-body motion. Without the file, the built-in low-poly model is used. Settings → Character models switches between them.

### Announcer

`audio.js` plays voice clips if `assets/voice/manifest.json` exists, mapping event keys to MP3 files, for example `{"goal": ["goal1.mp3"], "stamp": ["stamp.mp3"]}`. Keys: `kickoff goal firstclass stamp steal juke block express registered overtime final`.
