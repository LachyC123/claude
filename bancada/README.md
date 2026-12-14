# BANCADA

An original three-a-side arcade sport, played in a sold-out arena under a 36 m roof. FORGE (orange) against VOLT (blue). You carry the ball, throw it into the goal, and you're allowed to flatten anyone.

There's no fixed goalkeeper. Whoever drops into their own box keeps goal, so somebody on your team has to stay back. You control one player for the whole match.

Open `index.html` through any static server (`npx serve .` or `python3 -m http.server`) and press PLAY. There's no build step. Three.js is vendored in `vendor/`.

## The rules

- **Goals.** Each end has a goal 5.4 m wide and 2.4 m high. Every goal is worth 1. First to 7, or the most goals when the clock runs out. A tie goes to sudden death.
- **The box.** The half-circle in front of each goal holds one defender at a time. The first defender to step in keeps goal: they get the keeper controls, and nobody can tackle them. Attackers and a second defender are held at the line, so everyone else shoots from outside it. A loose ball inside the box belongs to whoever is keeping. A human who steps into their box takes over from a CPU teammate who was keeping.
- **Holding.** A keeper who catches the ball has 6 seconds to throw or punt it out.
- **Rotation.** CPU teammates decide who stays home. When the other team has the ball, one of them drops into goal. When you have it, one hangs back as the safety. Use **ORDER** to change this (see below).
- **Carrying.** Carrying the ball slows you a little and drains stamina, so you'll have to pass.
- **Jump ball.** Every restart is a ball tossed straight up from the centre spot.
- **The stand.** Steals, WRECKs, blocks, jukes and saves fill your team's **STOMP** meter. When it's full, the crowd starts stomping. Your next drive is a **Stomp Shot**, and it goes straight through a keeper or a blocker.

## Orders

Press **ORDER** to cycle what your CPU teammates do:

| Order | What they do |
| --- | --- |
| AUTO | One drops into goal when you're defending and hangs back as the safety when you attack. |
| STAY BACK | The nearest CPU teammate shouts "I'VE GOT THE NET" and stays in goal whatever happens. |
| PUSH UP | Everyone attacks. The net is empty unless somebody runs back. |

The current order shows in the bottom-right corner.

## Keeping goal

When you're in your own box without the ball, the buttons change:

| Button | In goal |
| --- | --- |
| SHOOT | Catch. Hands up for a third of a second. Time it as the shot arrives and you **CLAIM** it clean, even off a hard drive. Late, and only softer shots stick. |
| LOB | Leap. Jump with your arms up, for shots under the bar and lobs. |
| TACKLE | Dive. The stick picks the direction. Push the side the ball is going and the dive only goes as far as it has to. With no stick input it dives toward where the ball will cross. You leave the floor, higher for shots above shoulder height. |
| PASS / LOB (holding the ball) | Throw it out / punt it long. |

Without pressing anything your body still blocks, but anything hard spills off it.

**Keeper cam.** With one human player, once the ball comes into your half while you're in goal, the camera swings behind you, inside the goal, and the stick is remapped to match. It can be turned off in Settings.

## Tackling

| Move | How | What it does |
| --- | --- | --- |
| Bump | TACKLE | Short shoulder charge. Legal on anyone outside the box, ball or not. Hit a carrier and the ball pops loose. |
| Dive | TACKLE while sprinting | Long reach, but you end up on the floor and can't tackle for a moment. |
| WRECKED | Dive into a carrier from behind, or hit them at full speed | The sound drops out, then the hit lands: freeze frame, chromatic split, camera kick, slow-mo. The victim is launched and spins. The boards flash your colour and the crowd goes up. |
| Flying tackle | LOB to jump, then TACKLE in the air | Launches you at the nearest opponent in front. Lands as a WRECK on anyone moving fast, and it's the only hit that takes a jumping or diving player out of the air (SKY HIGH). Miss and you're on the floor for a while. |
| Spin | TACKLE while carrying | Tackles that land during the spin miss. The tackler stumbles: JUKED. |
| Brace | Face a bumping defender | A carrier squared up to a bump fends it off. Dives and hits from the side or behind still strip the ball. |
| Hold on | Automatic | For a moment after you gain the ball, tackles bounce off (your ring flashes white). |

A tackler who lands a hit keeps their momentum and gets a short speed surge plus some stamina back. Two or three hits within 5 seconds count as a DOUBLE or TRIPLE. Bodies that hit the boards bounce off them. Gamepads rumble.

## Jumps, dives and blocks

Without the ball, **LOB** is your jump, and what it does depends on the ball:

- **Layout.** If a pass or shot is about to go past just out of reach (roughly 1 to 3.5 m away), LOB launches a full-length dive at the spot where it will pass. You can press it early: the dive waits up to half a second for the ball to get close, then times itself to arrive with it. A layout catches passes (DIVING CATCH, or DIVING PICK off the other team) and blocks shots (DIVING BLOCK). You land in a slide.
- **Jump.** Otherwise you go straight up with your arms high, for passes over your head and shots you can get in front of (SKY BLOCK). You can steer a little in the air, and TACKLE turns the jump into a flying tackle.

**Body blocks.** Stand in the path of a shot or pass and your body stops it. Catchable balls are taken (INTERCEPTED); harder ones deflect off you (BLOCKED). The check follows the ball's path every frame, so even a fast drive can't skip through a body. Facing the ball square makes you a bigger target. Your own team's shots pass through you.

**Pass magnetism.** A pass bends toward the teammate it was thrown to, more strongly over the last few metres, and its height is eased so it arrives at chest height. That teammate also gets a bigger catch radius and first claim on the ball over a defender marking them. A defender standing in the passing lane still picks it off.

CPU players use jumps and layouts too: for passes going wide of them, balls over their heads and shots they can get across.

## Shots

| Shot | How |
| --- | --- |
| Drive | Hold SHOOT to charge, release. Harder shots fly harder and higher. Push the stick across the goal to pick a side. |
| Bender | Hold up or down (across the goal) firmly as you release. It swings out and curls back into the far corner. |
| Lob | LOB. A chip that drops under the bar. It beats a keeper who is off the line or on the floor. |
| One-timer | Press SHOOT while a pass is on its way to you. You shoot first time, before the keeper can set. |
| Stomp Shot | Any drive with a full STOMP meter. |

In CPU-vs-CPU test runs at Regular difficulty, a 3-minute match averages about 4 to 5 goals, about a quarter of shots go in, and roughly one in three is blocked by a body or saved. Each team has a keeper in the box for roughly 60% of live play.

## Controls

|  | Keyboard A | Keyboard B | Gamepad |
| --- | --- | --- | --- |
| Move | WASD | Arrows | Left stick |
| Sprint | Shift / Space | Right Ctrl / Num + / Num 0 | RT / R1 / R3 |
| Pass (hold = lob pass; no ball = call for it) | J | Num 1 / , | A |
| Shoot (hold to charge; no ball = arm a one-timer) | K | Num 2 / . | X |
| Lob shot · no ball: jump / layout | I | Num 5 / ; | Y |
| Tackle / Spin · in the air: flying tackle | L | Num 3 / / | B |
| Order | U / H | Num 6 / M | LB / LT |
| Pause | Esc / Enter | | Start |

In the **Pick Sides** lobby, each device presses an action button to join, then left or right to pick a side. CPU players fill the empty spots, so anything from 1 player with two CPU teammates up to 4 players on gamepads works.

Touch controls appear on phones. The menu runs a live CPU-vs-CPU match in the background while the camera circles the arena.

CPU levels are Casual, Regular and Ringer. They change how the CPU passes, presses, rotates and keeps goal: reaction time, read error, dive speed, and how well they read a bender.

## Code

| File | What's in it |
| --- | --- |
| `src/match.js` | Rules, shots, passing and pass magnetism, jumps, layouts and flying tackles, swept body blocks, tackle resolution and hit feel (launch, hit-stop, impact frame, chains, rumble), the box rule and keeper controls (catch window, leap, dive, throw, punt), orders, scoring, broadcast/keeper/intro cameras |
| `src/ai.js` | CPU players: per-team plan for who stays home, roles (carry, support, safety, drop, keep, mark, guard, chase, cover, block), shot choice, three difficulty levels |
| `src/player.js` | Movement, stamina, vertical physics (launches, tumbles, bounces), state machine (bump, dive, slide, down, spin, stumble…) |
| `src/ball.js` | Ball physics, curve, posts and crossbar, goal-line and net detection |
| `src/model.js` | Built-in low-poly player with procedural animation |
| `src/tripo.js` | Loaders for the rigged Tripo athlete and the generated ball model |
| `src/arena.js` | The arena: wood court, LED ad boards, glass, two-tier bowl with an animated crowd, roof trusses and light ring, centre-hung cube scoreboard, goals with lamps and nets that bulge |
| `src/render.js` | Low-res render target, dithering, 5-bit colour, chromatic aberration and the impact frame |
| `src/fx.js` | Confetti, sweat, sparks, dust, rings, speed streaks, ball trails |
| `src/audio.js` | Sampled hits, crowd, horn, whistle, net and post, plus synthesized squeaks and stomps; crowd bed and chant loops; announcer clips |
| `src/input.js` | Keyboard A/B, up to 4 gamepads, touch stick and buttons |
| `src/ui.js` | HUD, callouts, player tags and shouts, order and keeper hints |

## Generated assets

Everything below was generated for this game. None of it is stock.

### Models

- `assets/models/athlete.gltf.json`: a rigged character from Tripo Studio, with idle, run, baseball pitch (used as the throw) and victory celebration clips. It's tinted per team. Horizontal root motion is stripped on load so the game owns movement. Dives, launches, tumbles and spins are layered on top as whole-body motion.
- `assets/models/ball.gltf.json`: the red-and-white ball, generated with Tripo v2.5 text-to-3D through fal.ai and scaled to the gameplay radius on load.

Without these files the built-in low-poly player and ball are used. Settings → Character models switches between them.

### Arena art (`assets/arena/`, fal.ai)

| File | Model |
| --- | --- |
| `floor.jpg` (court wood), `crowd_a.jpg` / `crowd_b.jpg` (stand texture, the second one hue-shifted to blue), `keyart.jpg` (loading screen) | FLUX |
| `logo_bancada.png` (league logo), `ads.jpg` (four made-up sponsors for the LED boards: Grippo Shoes, Molar Gum, Torra Energy Drink, Pico Telecom) | Ideogram v2 |
| `logo_forge.png`, `logo_volt.png` (team crests) | Recraft v3 (vector) |

The court markings, team names and scoreboard screens are drawn on canvas at load time.

### Audio (`assets/sfx/`, `assets/voice/`, fal.ai)

- Hits, crowd "ooh", roar, horn, whistle, net and post: CassetteAI sound effects and Stable Audio. They were trimmed, given decays and normalised with ffmpeg.
- `amb_crowd.mp3` and `chant.mp3`: Stable Audio, crossfaded into seamless loops.
- Announcer and teammate shouts: ElevenLabs TTS through fal.ai. `assets/voice/manifest.json` maps event keys to clips. The keys are `kickoff goal stamp steal juke block save express registered overtime final team0 team1 stay push call`.

Shoe squeaks, bumps and the stand's stomp are still synthesized in WebAudio. If a sample is missing, the game falls back to a synthesized version.
