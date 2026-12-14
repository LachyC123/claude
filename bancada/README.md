# BANCADA

An original two-a-side arcade sport with a goalkeeper in each goal. It's played in a municipal sports hall at night, in front of whoever stayed to watch. Bibs against shirts. You carry the ball, throw it past the keeper, and you're allowed to flatten anyone. You control one player for the whole match. Keepers are always CPU.

Open `index.html` through any static server (`npx serve .` or `python3 -m http.server`) and press PLAY. There's no build step. Three.js is vendored in `vendor/`.

## The rules

- **Goals.** Each end has a goal 5.4 m wide and 2.4 m high, guarded by a CPU keeper. Every goal is worth 1. First to 7, or the most goals when the clock runs out. A tie goes to sudden death.
- **Keeper's area.** Only the keeper may stand in the shaded half-circle in front of each goal, so outfield players shoot from outside it. A loose ball inside the area belongs to the keeper. Keepers hold what they catch and throw it out to whichever teammate is open.
- **Keepers.** A keeper reads a shot after a short reaction time, shuffles across, and dives when it can't step there. Slower shots are caught; hard ones are parried back into play. Top corners, benders, one-timers and lobs over a keeper who has come off the line beat them. A shot straight at the keeper doesn't.
- **Carrying.** Carrying the ball slows you a little and drains stamina, so you'll have to pass.
- **Jump ball.** Every restart is a ball tossed straight up from the centre spot.
- **The stand.** Steals, WRECKs, blocks, jukes, saves and interceptions fill your team's **STOMP** meter. When it's full, the crowd starts stomping on the metal bleachers. Your next drive is a **Stomp Shot**, and it goes straight through a keeper or a blocker.

## Tackling

| Move | How | What it does |
| --- | --- | --- |
| Bump | TACKLE | Short shoulder charge. Legal on anyone, ball or not. Hit a carrier and the ball pops loose. |
| Dive | TACKLE while sprinting | Long reach, but you end up on the floor and can't tackle for a moment. |
| WRECKED | Dive into a carrier from behind, or hit them at full speed | Big hit: the sound drops out, the hit lands, slow-mo. |
| Spin | TACKLE while carrying | Tackles that land during the spin miss. The tackler stumbles: JUKED. |
| Brace | Face a bumping defender | A carrier squared up to a bump fends it off. Dives and hits from the side or behind still strip the ball. |
| Hold on | Automatic | For a moment after you gain the ball, tackles bounce off (your ring flashes white). |

Keepers can't be tackled. Nobody can reach them in their area.

## Shots

| Shot | How |
| --- | --- |
| Drive | Hold SHOOT to charge, release. Harder shots fly harder and higher. Push the stick across the goal to pick a side. |
| Bender | Hold up or down (across the goal) firmly as you release. It swings out and curls back into the far corner, and keepers read it late. |
| Lob | LOB. A chip that drops under the bar. It beats a keeper who is off the line or on the floor after a save, and is easily caught otherwise. |
| One-timer | Press SHOOT while a pass is on its way to you. You shoot first time, faster than the keeper can react. The best shot in the game. |
| Stomp Shot | Any drive with a full STOMP meter. |

Rough scoring rates against a settled Regular keeper, from 60-shot test runs aimed at the corners:

| | 5–8 m | 8–12 m | 12–16 m |
| --- | --- | --- | --- |
| Drive | 50% | 30% | 20% |
| Bender | 55% | 20% | 20% |
| One-timer | 55% | 60% | 25% |
| Lob | 12% | 15% | 12% |

## Controls

|  | Keyboard A | Keyboard B | Gamepad |
| --- | --- | --- | --- |
| Move | WASD | Arrows | Left stick |
| Sprint | Shift / Space | Right Ctrl / Num + / Num 0 | RT / R1 / LB |
| Pass (hold = lob pass; no ball = call for it) | J | Num 1 / , | A |
| Shoot (hold to charge; no ball = arm a one-timer) | K | Num 2 / . | X |
| Lob shot | I | Num 5 / ; | Y |
| Tackle / Spin | L | Num 3 / / | B |
| Pause | Esc / Enter | | Start |

In the **Pick Sides** lobby, each device presses an action button to join, then left or right to pick a side. CPU players fill the empty spots. That covers:

- 1 player with a CPU teammate.
- 2-player co-op or head-to-head.
- Up to 4 players with gamepads.

Touch controls appear on phones. The menu runs a live CPU-vs-CPU match in the background.

CPU levels are Casual, Regular and Ringer. They change both the outfield AI and the keepers' reaction time, read error, dive speed, and how well they read a bender.

## Code

| File | What's in it |
| --- | --- |
| `src/match.js` | Rules, shots, passing, tackle resolution, goalkeepers (reading, diving, catching, parrying, throwing out), keeper's area, scoring, camera, hit-stop and slow-mo |
| `src/ai.js` | CPU outfield players: roles (carry, support, press, guard, mark, chase, cover, block, wait), spin reads, shot choice against the keeper, three difficulty levels |
| `src/player.js` | Movement, stamina, state machine (bump, dive, slide, down, spin, stumble…) |
| `src/ball.js` | Ball physics, curve, posts and crossbar, goal-line and net detection |
| `src/model.js` | Built-in low-poly player with procedural animation (keepers get their own kit and gloves) |
| `src/tripo.js` | Loaders for the rigged Tripo athlete and the generated ball model |
| `src/arena.js` | The sports hall: painted multi-sport floor, padded boards, goals with nets that bulge, bleachers and crowd, scoreboard |
| `src/render.js` | Low-res render target, dithering and 5-bit colour ("console filter", can be switched off) |
| `src/fx.js` | Confetti, sweat, sparks, dust, rings, ball trails |
| `src/audio.js` | All SFX synthesized in WebAudio: shoe squeaks, post rings, net swish, the stand's stomp, the silence-before-the-hit beat; optional announcer clips |
| `src/input.js` | Keyboard A/B, up to 4 gamepads, touch stick and buttons |

### Generated models

- `assets/models/athlete.gltf.json`: a rigged character from Tripo Studio, with idle, run, baseball pitch (used as the throw) and victory celebration clips (export id `01a27578-4727-7ab7-b7f5-36c5f496c784`). It's tinted per team, and in keeper colours for keepers. Horizontal root motion is stripped on load so the game owns movement. Dives, falls and spins are layered on top as whole-body motion.
- `assets/models/ball.gltf.json`: the red-and-white ball, generated with Tripo v2.5 text-to-3D through fal.ai and scaled to the gameplay radius on load.

Without these files the built-in low-poly player and ball are used. Settings → Character models switches between them.

### Announcer

`audio.js` plays voice clips if `assets/voice/manifest.json` exists. The manifest maps event keys to MP3 files, for example `{"goal": ["goal1.mp3"], "stamp": ["stamp.mp3"]}`. Keys: `kickoff goal stamp steal juke block express registered overtime final`.
