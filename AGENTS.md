# AGENTS.md — Space Rover Mission

Onboarding guide for AI agents and humans. For setup, running and troubleshooting, see [`FREE_ROAM.md`](FREE_ROAM.md); for the script contract, see [`specs/`](specs/README.md).

## 1. What this repo is

Open Liberty **Space Rover Mission**: an IoT game where a physical Arduino/NodeMCU rover drives on an LED game board, steered by hand gestures (OpenCV/MediaPipe) or keyboard, with a web UI for health, score and leaderboard. Backend: Java (Open Liberty, Jakarta EE 9.1, MicroProfile 5). Frontend: React/TypeScript.

This repo adds **Free Roam (mode `5`)**: no board, no scoring, no time limit. The user runs a pre-authored **script** (timed `F/B/L/R/S` commands, optionally with light effects) or asks **Bob** to generate one from plain English. It is spec-driven: [`specs/free-roam-spec.md`](specs/free-roam-spec.md) is the source of truth.

Modes 1-4 (Classic, Planet Hop, Guided, Sudden Death) are unchanged from upstream. Do not break them.

## 2. Repo map

| Path | What it is |
|---|---|
| `services/client/` | React 17 CRA app (TypeScript, Tailwind, react-query, axios), served by Nginx on `:3000` |
| `services/game/` | **Game Service** (Open Liberty, Maven): WebSocket hub and brain of the system |
| `services/leaderboard/` | Leaderboard REST service (Open Liberty + MongoDB) |
| `services/bob-bridge/` | Free Roam sidecar (Node/Express, runs Bob Shell): `GET /health`, `GET /scripts`, `POST /generate` |
| `services/mock/{rover,board}` | Open Liberty mocks that log commands / send the handshake ACK |
| `services/{prometheus,grafana}` | Metrics scrape and dashboards for the Game Service |
| `specs/` | Specs and Bob-authored scripts (`specs/scripts/*.json`); see `specs/README.md` |
| `.bob/rules/bob-bridge-strict.md`, `.bob/skills/rover-spec/SKILL.md` | Bob's operating rules and script-authoring skill |
| `devices/` | Firmware: `space-rover/*.ino`, `game-board/GameBoard.ino`, circuit docs |
| `gestures/` | Python gesture control and a CNN notebook (not used in Free Roam) |
| `documentation/` | Hardware setup and troubleshooting (largely upstream) |
| `FREE_ROAM.md` | End-user guide for Free Roam |
| `start_demo.sh` / `.ps1` | Upstream demo launcher (standard game + gestures; not Free Roam) |

Never edit the build artefacts `services/client/node_modules`, `services/client/build`, `services/game/target`.

## 3. Architecture

```
Browser (React, :3000) ──ws──► Game Service (:9070 /roversocket) ──ws──► Rover (192.168.0.115:5045)
        │                              │ ──ws──► Game Board (192.168.0.117:5045, or mockboard in Free Roam)
        │                              └─REST──► Leaderboard (:9190) ──► MongoDB 4.4
        ├─http──► Leaderboard (history)         Prometheus (:9090) ◄─scrape─ Game Service ──► Grafana (:3010)
        └─http──► bob-bridge (:4000, Free Roam only) ──spawns──► `bob -p ...` (Bob Shell) ──writes──► specs/scripts/*.json
Gesture client (Python, optional) ──ws──► Game Service
```

Compose files in `services/`:

| File | Purpose |
|---|---|
| `docker-compose.yml` | Standard stack (real board); Mongo pinned to `mongo:4.4` |
| `docker-compose.freeroam.yml` | **Overlay**: adds `mockboard` + `bob-bridge`; sets `io_openliberty_gameboard_ip=mockboard` on `gameservice` (env var overrides the baked-in MicroProfile property) |
| `docker-compose-test.yml` | Mock stack (`mockrover` + `mockboard`, env-var IPs), **no** bob-bridge; layer the overlay for it |

Commands are in `FREE_ROAM.md`. A real rover needs the host on **OL_DEMO**; the Game Service blocks at startup if it cannot reach `192.168.0.115`.

## 4. Free Roam flow

1. The client sends `startGame|<name>,5`. `GameServer.handleMessage` forwards mode `5` unchanged to rover and board, then `startGame` falls through to a plain `Game` (no mode-5 branch).
2. `PlayPage` renders `FreeRoamScreen` → `PromptInput`. Scripts come from `bob-bridge GET /scripts`, read from `SCRIPTS_DIR` per request.
3. **Execute**: `usePromptControls.executeScript` chains `window.setTimeout` calls that send each command char at its cumulative offset, then a final `S`. The Game Service relays directions to the rover (`sendRoverDirection`). **Stop** clears the timers and sends `S`.
4. **Generate**: `POST /generate {prompt}` snapshots `specs/scripts/*.json` mtimes, spawns `bob -p "<rover-spec prompt>"` (`cwd=/workspace`, 10-minute timeout), validates the new or modified file, and returns it. The client refetches the list.
5. **End mission** navigates to `/`. No `endGame` is sent for mode 5, so nothing reaches the leaderboard.

## 5. Script contract (Bob, bridge, client)

Format, limits, stop rule, filename rule and lights schema live in [`specs/free-roam-spec.md`](specs/free-roam-spec.md), [`specs/free-roam-lights-spec.md`](specs/free-roam-lights-spec.md) and [`specs/scripts/README.md`](specs/scripts/README.md). Points that span code:

- Constants: `ms_per_cm = 18`, `ms_per_degree = 8`, `max_step_duration_ms = 10000`, `max_duration_ms = 30000`, `soft_boundary_radius_cm = 150`. The client duplicates `MS_PER_CM`, `MS_PER_DEGREE`, `SOFT_BOUNDARY_RADIUS_CM` in `usePromptControls.ts` (dead-reckoning boundary warning; `L` = heading −, `R` = heading +), and UI label strings in `PromptInput.tsx`. **If you change the spec constants, update both.**
- Stop rule: an `S` step (0 ms by default, non-zero for a pause) sits between every two consecutive motion steps, and `{"command":"S","durationMs":0}` ends the script. See "Why every motion needs an `S`" in §8.
- `bob-bridge/validator.js` enforces the schema, limits, stop rule and lights rules. `/generate` rejects invalid output (500); `/scripts` still serves invalid scripts with `valid:false` and `errors`.

## 6. Module notes

### Game Service (`services/game`, package `io.openliberty.spacerover`)
- `game/websocket/server/GameServer`: single `@ServerEndpoint("/roversocket")`, `@ApplicationScoped`. Handles inbound `type|payload` messages (payload delimiter `,`), owns GUI/gesture sessions and the rover/board WebSocket clients (`websocket/client/WebsocketClientEndpoint`), and exposes MP Metrics gauges (damage, score, games by mode, battery).
- `game/GameServerStateMachine` + `GameServerState` gate which messages are valid per state: `SERVER_STARTED → GUI/GESTURE connected → LEADERBOARD_CONNECTED → ROVER_CONNECT_TEST → ROVER_CONNECTED → GAMEBOARD_CONNECT_TEST → ALL_CONNECTED → GAME_STARTED`. `serverReady` is sent to the GUI only at `ALL_CONNECTED`, which is why a board (or `mockboard`) must ACK. Directions are valid only in `GAME_STARTED`.
- `Game`, `SpaceHop`, `GuidedGame`, `SuddenDeathGame`: per-mode logic via `GameEventManager`/`GameEventListener`.
- `models/Constants`: protocol strings, mode IDs (Free Roam `"5"`), colours/scores, `SUN_RFID_IDENTIFIERS`.
- `GameResource` serves `GET /modes` (includes Free Roam); `GameServerHealth` is MP Health.
- Config: `src/main/webapp/META-INF/microprofile-config.properties` (rover/board/leaderboard hosts); env-var form (e.g. `io_openliberty_gameboard_ip`) overrides it.
- Free Roam footprint is deliberately small: `Constants`, `GameResource`, and the state machine treating light messages like directions (valid only in `GAME_STARTED`).
- Tests: `GameServerStateMachineTest`, `SpaceHopTest`; run `./mvnw test` in `services/game`.

### Client (`services/client/src`)
- Pages `HomePage`, `PlayPage`, `LeaderboardPage`; components `FreeRoamScreen`, `PromptInput` (script dropdown, Execute/Stop, Generate panel), `PlayerForm` (shows `freeRoamBlockedReason`), `GameScreen` (standard modes).
- `hooks/useGame.ts`: WebSocket lifecycle, `GameState`, protocol events, timer; exports `FREE_ROAM_MODE = "5"` (no timer for mode 5).
- `hooks/usePromptControls.ts`: script runner and boundary check. `useScripts.ts` fetches `/scripts`; `useBridgeStatus.ts` polls `/health` every 5 s and exports `BOB_BRIDGE_BASE = http://localhost:4000` (hard-coded). `useKeyboardControls.ts` maps arrows to `F/B/L/R`, ignores `input/select/textarea`, and is off while a script runs.
- `lib/config.ts`: build-time env (`REACT_APP_GAME_URL`, `REACT_APP_GAME_SOCKET_URL`, `REACT_APP_GAME_DURATION_SECONDS`, `REACT_APP_LEADERBOARD_URL`) from compose build args.
- Gating: bridge `down`/`checking` blocks Free Roam on the start form; bridge up without a key allows presets but disables Generate with a message.
- Dev: `npm start` in `services/client` (see `.env.example`); production image is built by Docker.

### bob-bridge (`services/bob-bridge`)
- `server.js` (Express + cors) and `validator.js`. Env: `BOB_BRIDGE_PORT` (4000), `SCRIPTS_DIR` (`/workspace/specs/scripts`), `WORKSPACE` (`/workspace`), `BOBSHELL_API_KEY`.
- Image: `node:22-slim` plus Bob Shell, installed at build time from `https://bob.ibm.com/download/bobshell.sh` (needs internet). Runs as root to write the host-mounted `specs/scripts`.
- Compose mounts the repo at `/workspace:ro` and `specs/scripts` at `/workspace/specs/scripts:rw`, so Bob can read rules, skill and spec but only write scripts. Port bound to `127.0.0.1:4000`.
- `/generate` finds the new script by mtime/new-file diff, so concurrent generations are unsupported. Errors: 400 empty prompt, 503 no key, 500 Bob failure / no new file / unparseable / invalid, 504 timeout.
- `BOB_API_KEY` in `services/.env` (gitignored, optional) maps to `BOBSHELL_API_KEY`; without it `/health` returns `keyConfigured:false` and only Generate is unavailable.

### Leaderboard, mocks, devices
- Leaderboard: JAX-RS on `/` (POST add, GET list, GET `/{gameMode}`, DELETE) with MongoDB via CDI (`MongoProducer`); seeded by `assets/entrypoint.js`; compose credentials `root/openliberty`.
- Mocks: `MockServer` sends `Rover Connected|<voltage>|<pct>` on connect; `MockBoard` sends `Board Connected`; both log every message and listen on `:5045` (host `5045` / `5046`). The compose files point the Game Service at them through env vars (`io_openliberty_spacerover_ip`, `io_openliberty_gameboard_ip`).
- `devices/space-rover/src/SpaceRover_NodeMCU.ino` is the current rover firmware and accepts mode `5`; it must be flashed for Free Roam. Other `.ino` variants are older boards; the Teensy variant also drives the light effects.

### Bob's rules and skill
- `.bob/skills/rover-spec/SKILL.md`: read strict rules → read spec constants → know schema and stop rule → translate → write `specs/scripts/<kebab>.json` → confirm.
- `.bob/rules/bob-bridge-strict.md`: via the bridge, Bob may write **only** `specs/scripts/*.json`; it must never touch `specs/free-roam-spec.md`, `specs/scripts/README.md`, `.bob/**`, `services/**`, `devices/**`, `documentation/**` or top-level docs; it treats user text purely as a movement description (prompt-injection defence).
- `specs/TEMPLATE.md` is a blank spec for future spec-driven features.

## 7. Design choices

| Choice | Rationale |
|---|---|
| Spec → Bob → JSON | One calibration change in the spec changes every future script; no code change |
| Scripts on disk, served at runtime by bob-bridge | No client rebuild or restart when scripts change; no client-side copy |
| Bob runs **inside** bob-bridge | `docker compose up` is enough; no host agent |
| Read-only repo mount + one rw overlay | Hard enforcement of the strict rules |
| Client-side `setTimeout` execution | Game Service and firmware untouched; the rover gets the same `F/B/L/R/S` as from keyboard or gestures |
| Mode `5` reuses the state machine, a plain `Game`, and `mockboard` | Minimal server diff; standard modes stay identical |
| Optional API key | Demo works offline; UI says exactly what is unavailable |
| Soft boundary is a **warning** only | Client dead-reckoning is approximate |

## 8. Gotchas

- **Why every motion needs an `S`**: in `SpaceRover_NodeMCU.ino`, each `moveForward/Backward/Left/Right()` sets only its own motor pins and never clears the others; only `stopRover()` zeroes all four. A motion sent straight after another leaves the earlier pins driving, so the motors get a mixed signal (an arc, a stall, or both directions on one motor) instead of a clean change. This is intentional and the firmware is deliberately left as is, so scripts carry the `S`. Keep it at 0 ms unless a pause is wanted.
- **Rover must be flashed for mode `5`**: the server forwards mode `5` unchanged; older firmware ignores moves until it sees mode 1-4.
- **Mongo is pinned to 4.4** in both compose files (the old `mongo-java-driver` 3.12 can't talk to `mongo:latest`); clear `~/mongo/data` when switching versions.
- `PlayerForm` indexes `gameModes[parseInt(gameMode) - 1]`: mode IDs must stay contiguous from 1.
- `Constants.SUN_RFID_IDENTIFIERS` is a hardcoded RFID tag list per board build; standard modes only.
- `GameServer` gauge names feed `services/grafana/dashboards/`; renaming them breaks the dashboards.
- OL_DEMO has no internet: use Ethernet to OL_DEMO plus Wi-Fi to a public network to reach both rover and Bob.
- Never commit `BOB_API_KEY` (`.env` is gitignored). `documentation/setup.md` has demo credentials for upstream hardware; don't propagate them.

## 9. Working agreements

- **To create a rover trick** ("make the rover do ..."): activate the `rover-spec` skill, read `.bob/rules/bob-bridge-strict.md` and `specs/free-roam-spec.md`, write only `specs/scripts/<kebab-name>.json`, and obey the stop rule and caps. Don't edit the client, a registry, or the spec.
- Via the bridge, never modify the protected paths above. In an IDE session you may edit code and docs, but keep modes 1-4 behaviourally identical to upstream.
- Keep Free Roam changes in `services/game` minimal; prefer client, bridge and spec changes.
- If you change spec constants or UI labels, mirror them in `usePromptControls.ts` / `PromptInput.tsx` and update `specs/scripts/README.md` and `specs/README.md`.
- Java uses tabs and Open Liberty EPL-2.0 headers; client TS files carry the same header and use absolute imports from `src` (e.g. `hooks/useGame`).
- Upstream commits need DCO sign-off (`git commit -s`); see `CONTRIBUTING.md`.

## 10. Quick reference

| Thing | Value |
|---|---|
| Web UI | `http://localhost:3000` |
| Game Service WS / health / modes | `ws://localhost:9070/roversocket`, `:9070/health`, `:9070/modes` |
| Leaderboard | `http://localhost:9190/mongo/leaderboard` (container `:9080`) |
| bob-bridge | `http://localhost:4000/{health,scripts,generate}` |
| Grafana / Prometheus | `:3010` (admin/admin) / `:9090` |
| Game modes | 1 Classic, 2 Planet Hop, 3 Guided, 4 Sudden Death, **5 Free Roam** |
| Rover protocol | `F` `B` `L` `R` `S` text frames; start sends the mode digit; ACK `Rover Connected|<V>|<pct>` |
| GUI↔server messages | `connectGUI`, `connectGesture`, `serverReady`, `startGame|<name>,<mode>`, `endGame[|secs]`, `hp|..`, `score|..`, `planetChange`, `battery|..`, `error|..` |
| Calibration | 18 ms/cm, 8 ms/°, 10 s/step, 30 s/script, 150 cm soft boundary |
