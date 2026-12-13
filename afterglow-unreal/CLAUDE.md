# Afterglow Arena: handoff notes for Claude

Read this before touching the Unreal project. It explains the game, how the code is put together,
what state it's in, and what to do next. The player-facing README is `README.md` in this folder.

## The game in one paragraph

Afterglow Arena is a colourful third-person **3v3 hero shooter** with one capture point. Two
brothers play it together from separate PCs, one hosting and one joining, with bots filling the
empty slots. It's set at **THE LAST LIDO**, a faded 1980s seaside swimming complex at golden hour:
- the capture point is in a drained main pool;
- there's a promenade and a balcony with a diving board;
- the edges have changing-room alleys, beach and sea.

The two operators are **RIPTIDE** (rescue skater, water) and **CLANK** (change-machine repair bot,
pinball/arcade). It's an original game and must stay that way: don't borrow characters, names,
maps or art from existing games.

### What the owner asked for (design pillars, in their words)
1. "I want this game to feel **genuinely competitive**." Fairness, readable fights, skill expression,
   no cheap deaths, good netcode.
2. "Gameplay needs to feel **extremely arcadey in terms of fx, vfx, hit feedback**." Every hit should
   feel loud: hitmarkers, numbers, hit-stop, screen punch, sound.
3. "Make sure **abilities look really visually impressive with lots of detail**."
4. It must be built in **Unreal Engine** (not the browser), using **Tripo3D** for assets and the
   **Unreal and Blender MCPs** where they help.

## Where it came from

A complete, tested **web version** is in `../afterglow-arena/`, built with Three.js, TypeScript and a
Node authoritative server. It was checked by a typecheck, a nav check, a sim check, a bot match and
a two-browser end-to-end test. Several Unreal files port it number for number, so when a design
question comes up, the web version is the reference:
- `../afterglow-arena/shared/arena.ts`: map solids, spawns, capture zone.
- `../afterglow-arena/shared/nav.ts`: bot navigation graph.
- `../afterglow-arena/shared/ops.ts`: operator and ability tuning.
- `../afterglow-arena/server/room.ts`: match rules, capture and overtime.
- `../afterglow-arena/server/bots.ts`: bot brain.

## Current status (be honest with the user about this)

- **The C++ has never been compiled.** It was written in a cloud session with no engine. A review
  pass fixed the likely errors, but expect a round of compile fixes. Build first, fix everything,
  then playtest.
- The Tripo3D characters are in `Art/Tripo/` and have been checked headlessly in Blender:
  - one textured mesh each (about 21k triangles, 2048 texture);
  - an 80-bone Unreal-style skeleton (`root`, `pelvis`, `spine_01`…, `foot_l`, `ball_l`…);
  - 1 m tall; the game rescales them to 182 cm (Riptide) and 190 cm (Clank);
  - they face **+X** in Blender, and the game measures the facing from the foot bones at runtime;
  - every clip's skeleton matches its mesh.
- Clips:
  - Riptide: Idle, Run, Jump, Surf, Win.
  - Clank: Idle, Run, Jump, Win. Clank has no Surf clip; the code falls back to Run or Jump.
  - Neither has a Hit clip. Hit reactions are procedural: flash, hit-stop and squash.
- Nothing has been playtested in Unreal yet.

## Build and run

- Needs UE 5.5 (5.6 should work) and Visual Studio 2022 with the C++ game workload.
- Build steps:
  1. Right-click the `.uproject` and choose Generate VS project files.
  2. Build **Development Editor Win64**.
  3. Or run the engine's `Build.bat AfterglowArenaEditor Win64 Development -Project=<path>.uproject`.
- The build uses `bUseUnity = false` on purpose: several `.cpp` files have file-local colour constants with the same names.
- **No `.umap` is needed.** The game uses `/Engine/Maps/Entry`, and the GameMode builds everything at runtime.
- After the first build, run `Tools/setup_assets.py` in the editor (Tools → Execute Python Script):
  - It creates the materials `M_ArenaGlow` (unlit emissive), `M_ArenaAdd` (additive) and `M_ArenaRim` (translucent fresnel overlay, with a `Flash` parameter).
  - It imports the Tripo FBXs to `/Game/Characters/<Name>/SK_<Name>` and `A_<Name>_<Clip>`.
  - The code falls back to BasicShapeMaterial and procedural figures if these are missing, so the game runs either way.
- Play In Editor: **Esc stops PIE**, so the menu is also on **M**.
  - For two players in PIE, set Net Mode to "Play As Listen Server" with 2 players.
  - For the real thing: Host (listen server, port 7777) and Join by IP from the menu.

## Architecture (Source/AfterglowArena)

| File | Role |
|---|---|
| `ArenaTypes.h` | **All tuning lives here.** Distances are in cm, speeds in cm/s, times in seconds. Operator stats, ability numbers, match rules, team colours. |
| `ArenaMap.*` | Map data in "arena metres" (from the web build), converted with `ToUE(x,y,z) = FVector(-z*100, x*100, y*100)`, yaw with `YawToUE`. Solids (with slopes, team gates, rails and camera-ignore flags), spawns, the capture zone, the nav graph, A* (costs in cm). |
| `ArenaWorld.*` | Local, unreplicated actor that builds the arena from `/Engine/BasicShapes` on every machine: the server for collision, clients for visuals. Also lighting, sky, dressing, and the animated capture ring. Team gates block the enemy team only (the capsule calls `IgnoreComponentWhenMoving` on its own team's gates). |
| `ArenaGameState.*` | Replicated match state, plus **NetMulticast events** (`MC_Fire/ShotEnd/Damage/Kill/Cast/Bump/PinHit/Splash/Announce`) that each forward to the local `AArenaFx`. |
| `ArenaGameMode.*` | **Server authority**: warmup → countdown → playing → ended; shots; damage; streaks; abilities; capture and overtime; respawns; bot fill; rematch with swapped sides; host-only lobby commands. |
| `ArenaCharacter.*` | Pawn plus `UArenaMovement` (a CMC subclass). Currents, wave surfing and bumper launches happen inside the **predicted** movement step (`CalcVelocity`, `UpdateCharacterStateBeforeMovement`). Local instant "ghost" shots, camera (spring arm 460 with a shoulder offset, FOV 100, trauma shake, FOV punch), Clank's bumper placement preview, animation (skeletal single-node clips or procedural limb swing), feedback hooks. |
| `ArenaEntities.*` | Replicated `AStreamActor` (Slipstream current), `ABumperActor`, `AWaveActor` (Breaker), `APinballActor` (Multiball; the server simulates it with sweeps). Each has detailed layered visuals and registers with GameState. |
| `ArenaFx.*` | Local spectacle: pooled particles (700 meshes) and lights (12), ring waves, shot visuals, impact bursts, plus all HUD feedback state (damage numbers, hitmarkers, combo, kill feed, banners, stamps, screen flash, hurt direction, trauma, FOV kick). |
| `ArenaAudio.*` | Procedural sound: synthesised PCM per cue through `USoundWaveProcedural`, cached. No sound assets needed. |
| `ArenaHUD.*` | Canvas HUD: score plates, clock and overtime, capture bar and presence pips, HP and cooldowns, crosshair and hitmarker, nameplates, damage numbers, feed, banners, low-HP vignette, hurt arc, scoreboard (K/D/damage/crits/accuracy/objective time/ping), end screen. |
| `ArenaPlayerController.*` | Enhanced Input built **in code** (no input assets), the Slate menu (name, operator, rules, host/join, settings), and server RPCs for lobby commands. |
| `ArenaBot.*` | AIController port of the web bot brain: line-of-sight perception, retreat when hurt, route preference, nav-graph path following, imperfect aim per difficulty, strafing, stuck recovery, abilities used as movement tools, ults in fights. |
| `ArenaSettings.*` | Sensitivity, volume, shake and quality, saved to GameUserSettings.ini. |
| `ArenaPlayerState.*` | Team, operator, stats (kills, deaths, damage, crits, capture time, shots, hits), bot and host flags. |

### Netcode model
- **Listen server.** The host is authoritative.
- **Shooting:**
  1. The client draws its shot immediately (a "ghost" matched by `Seq`).
  2. It sends `Server_Fire(Seq, Yaw, Pitch)`.
  3. The server rebuilds the same shot with the shared `AArenaCharacter::MakeShot` and simulates the projectile.
  4. Hits are tested against targets **rewound** by ping + 50 ms (capped at 200 ms), using each character's position `History`.
- **Crits** are hits more than 142 cm above the feet, for ×1.5 damage.
- **Movement** is Unreal's predicted CharacterMovement. Ability movement (currents, waves, bumpers) is computed inside the predicted step, so it doesn't rubber-band.
- **Cosmetic events** are multicasts. Each machine turns them into its own effects; effects are never replicated.

## Gameplay reference (numbers in `ArenaTypes.h`)
- **Riptide:**
  - 220 HP, speed 660.
  - Slugs: 24 damage, 0.30 s fire interval, fast, slight drop.
  - **Slipstream** (E, 11 s cooldown): skate up to 2.6 s while recording a path. The path becomes a 10 s current that teammates ride at 1450 cm/s.
  - **Breaker** (Q): a 0.55 s wind-up, then a wave that travels 1.7 s. It carries allies, launches enemies and deals 45 damage once each. It breaks on tall walls.
- **Clank:**
  - 260 HP, speed 590.
  - Tokens: 34 damage, 0.46 s fire interval, lobbed, ricochet once.
  - **Bumper** (E held to aim, wheel rotates, release places, RMB cancels; 9 s cooldown): a 22 s pinball bumper that launches anyone, and adds part of their incoming speed.
  - **Multiball** (Q): three pinballs, 42 damage on hit with knockback, capped at 3 hits per target per cast.
- **Match:**
  - The point unlocks after 8 s and takes 4.5 s to capture; more people capture faster.
  - The holder scores 1 point per 1.25 s, to 100.
  - Score can't reach 100 while the point is contested; that triggers overtime, with a 3 s fuse that refills while contested.
  - 6-minute limit; respawn 5 s; spawn shield 2 s; health regenerates after 5 s out of combat.
  - Ultimates charge over time and from damage dealt.

## Conventions
- Keep tuning in `ArenaTypes.h`. Keep map data in `ArenaMap.cpp`, in arena metres.
- The server decides; clients only predict their own movement and draw their own shot early.
- New feedback goes through a GameState multicast, then an `AArenaFx::On…` handler, then particles, lights, sound and HUD state.
- Don't put credentials, signed URLs or the owner's personal details in the repo.
- Branch: `claude/afterglow-arena-game-i2tp4m`.

## Next steps, in order
1. **Get it compiling.** Fix errors at the source. Suspects already flagged in review:
   - `Wave->Duration` in `ArenaAudio.cpp`;
   - `Sky->bRealTimeCapture` in `ArenaWorld.cpp`;
   - float/double ambiguities in `FMath` calls;
   - deprecation warnings.
2. Run `Tools/setup_assets.py`. Check that the characters stand on the ground, face forward, scale correctly and animate (Idle, Run, Jump).
   - If the facing is wrong, look at the toe-direction code in `AArenaCharacter::BuildVisual`.
   - If the import names come out wrong, see `import_clip`'s rename.
3. Playtest offline: warmup, Enter to start, bots fill the slots, a full match, then rematch.
   - Watch the log for `bot nav failure` warnings. Nav nodes are in `ArenaMap.cpp`.
4. Playtest a two-player listen server in PIE. Check:
   - shots land where aimed at ping, using `Net PktLag=80` to simulate it;
   - no rubber-banding on currents, bumpers and waves;
   - the HUD and feedback show on both machines.
5. **Polish toward the pillars.** Upgrade effects with Niagara where it clearly beats the pooled-mesh particles:
   - water spray, wave foam and Breaker crest;
   - pinball sparks and chrome trails;
   - Slipstream ribbons.
   Also: real materials for the arena (tiles, faded paint, copper, sea), and better character materials from the Tripo textures.
6. With the Blender MCP:
   - tidy the Tripo meshes if needed (stray parts, normals, weight problems in deformation);
   - make props (lifeguard chair, change machine, bumper and pinball meshes, signage) to replace basic shapes.
7. Package a Windows build so both brothers can play: Shipping, with `/Engine/BasicShapes` and `/Game/Materials` set to always cook.

## Useful checks
- Facing of the Tripo meshes: Blender `foot_l → ball_l` points +X.
- If a character floats or sinks, the mesh origin is at the feet; the mesh is placed at `-HalfH` (90 cm) under the capsule centre.
- The capsule is radius 45, half-height 90. The camera ignores solids flagged `noCam`. Shots pass through rails (they ignore `ECC_Visibility`).
