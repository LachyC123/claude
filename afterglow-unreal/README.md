# Afterglow Arena (Unreal Engine 5)

A loud, colourful third-person 3v3 hero shooter set at **THE LAST LIDO**, a faded seaside swimming
complex. Two operators, one capture point in the drained pool, and bots to fill empty slots.
Play it with a friend over LAN or the internet: one of you hosts, the other joins.

> **Status: written but not yet compiled.** The code was written in a cloud session with no
> Unreal Engine available, so it has never been built. Expect a handful of compile errors on the
> first build. Paste the errors from the Output window (or `Saved/Logs`) back into the chat and
> they'll get fixed.

## What's in it

- **RIPTIDE**, a fast rescue skater. Fires lifeguard slugs, which crit on head-height hits.
  - **E, Slipstream:** skate a route and it becomes a current your team can ride.
  - **Q, Breaker:** a surfable wave that carries allies and bowls enemies over.
- **CLANK**, a sturdy change-machine repair bot. Lobs tokens that ricochet once.
  - **E, Bumper:** hold to aim, use the wheel to rotate, release to place a pinball bumper that launches anyone.
  - **Q, Multiball:** throws three chrome pinballs.
- **Capture mode:**
  - The point unlocks after 8 s; holding it scores 1 point per 1.25 s, first to 100.
  - Contesting it triggers overtime, which ends after a 3 s fuse.
  - The match has a 6-minute limit.
- **Competitive core:**
  - The server is authoritative.
  - Lag compensation rewinds targets by up to 200 ms, so shots hit where you saw them.
  - Crits, client-side instant shots, predicted movement (currents, waves and bumpers included), and a respawn timer.
- **Arcade feedback:**
  - Hit-stop and squash-and-stretch on the victim, white hit flash, and popping damage numbers.
  - Hitmarkers: gold on crits, a big red X on kills, with a rising combo pitch.
  - Streak callouts and kill stamps.
  - Screen flashes, a hurt-direction arc, trauma camera shake and FOV punches.
  - Pooled particle bursts, light flashes and procedural sound for every event.
- **End-of-match stats:** kills, deaths, damage, crits, accuracy, objective time and ping. Hold Tab for the scoreboard at any time.
- **Rematch flow:** rematch, rematch with swapped sides, or return to warmup, without leaving the server.

## What you need

- **Unreal Engine 5.5** (5.6 should also work) from the Epic Games Launcher.
- **Visual Studio 2022** with the **Game development with C++** workload. In the installer, also tick the
  **Windows 10/11 SDK** and **.NET 4.8 targeting pack** (the Unreal docs list exactly what's needed).

## First build

1. Clone the repo and check out the branch:
   ```
   git clone https://github.com/LachyC123/claude.git
   cd claude
   git checkout claude/afterglow-arena-game-i2tp4m
   ```
2. In `afterglow-unreal/`, right-click `AfterglowArena.uproject` and choose
   **Generate Visual Studio project files**.
3. Open `AfterglowArena.sln`, set the configuration to **Development Editor / Win64**, and build
   (Ctrl+Shift+B). Alternatively, double-click the `.uproject` and say **Yes** when it offers to
   build the module.
4. Open the project in the editor.
5. **Import the Tripo3D characters and effect materials** (only needed once):
   - Go to **Tools → Execute Python Script…** and pick `Tools/setup_assets.py`.
   - This creates `M_ArenaGlow`, `M_ArenaAdd` and `M_ArenaRim` and imports both operators with their animations into `/Game/Characters`.
   - If you skip it, the game still runs, with simpler figures and materials.

## Playing

- **In the editor:**
  - Press **Play**. The map is built in code, so there's no level to open; the project's default map is the engine's `Entry` map.
  - In Play-In-Editor, **Esc** stops the session, so use **M** for the menu there.
- **For real games, package it:**
  - Go to **Platforms → Windows → Package Project**, then send your brother the packaged folder.
  - Or both of you build from source.

When the game starts, the menu opens over a live arena:

- **PLAY HERE:** run around offline. Press **Enter** to start a match against bots.
- **HOST FOR A FRIEND:** restarts as a listen server on port **7777** with your rules (1v1, 2v2 or 3v3, bots on or off, bot difficulty).
- **JOIN IP:** type the host's IP and press Join.

### Same house / same network
The host finds their local IP (`ipconfig` → IPv4, e.g. `192.168.1.23`). The other player joins that IP.
Allow the game through Windows Firewall when it asks.

### Over the internet
- The host forwards **UDP 7777** on their router to their PC, then shares their public IP.
- Or use a virtual LAN tool such as Tailscale or ZeroTier, and join the host's virtual IP. This needs no router changes.

### Controls

| Key | Action |
|---|---|
| WASD / Space | move / jump |
| Mouse / LMB | aim / fire |
| E | ability (Clank: hold to aim the bumper, wheel rotates, release places, RMB cancels; Riptide: press again to finish the current early) |
| Q | ultimate when charged |
| Tab | scoreboard |
| 1 / 2 | Riptide / Clank (in a match: swaps at your next respawn, or instantly in the spawn hut) |
| T | swap team (warmup) |
| Enter | start the match (host) |
| R / Y / L | rematch / swap sides + rematch / back to warmup (host) |
| Esc or M | menu (name, operator, rules, sensitivity, volume, screen shake, quality) |

### Things to try together
- 1v1 with bots off: pure duels on the point. Crits decide close fights.
- Clank bumpers on the pool's ramps to launch onto the balcony, and Riptide currents to rotate a whole team in.
- Breaker into an enemy on the point, then Multiball the people it knocks off.

## Project layout

| Path | Contents |
|---|---|
| `Source/AfterglowArena/ArenaMap.*` | the arena layout, spawns, capture zone and bot nav graph (ported 1:1 from the tested web build) |
| `ArenaWorld.*` | builds the arena geometry, dressing and lighting at runtime |
| `ArenaGameMode.*` | server rules: shots with lag compensation and crits, abilities, capture/overtime, respawns, match flow, bots |
| `ArenaCharacter.*` | the operator pawn, predicted movement extensions, local shooting, camera, animation |
| `ArenaEntities.*` | Slipstream currents, bumpers, Breaker waves, pinballs |
| `ArenaFx.*`, `ArenaAudio.*`, `ArenaHUD.*` | all feedback: particles, lights, sound synthesis, HUD |
| `ArenaBot.*` | bot brain |
| `ArenaPlayerController.*` | input and the menu |
| `Art/Tripo/` | Tripo3D-generated rigged operators and animation clips (FBX) |
| `Tools/setup_assets.py` | editor import script |

## Blender and Unreal MCP

These couldn't be used from the cloud session: they have to run on the PC with Blender and Unreal
installed. Once the project builds, running Claude Code locally with those MCP servers connected
makes it possible to tidy the Tripo meshes in Blender, iterate on materials, and build levels and
effects live in the editor.
