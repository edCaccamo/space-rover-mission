# Free Roam Mode

Free Roam (game mode `5`) lets you drive the rover in open space with no game board. You pick a pre-authored script, or describe a trick in plain English and Bob writes one. There is no scoring and no time limit.

| | Original game | Free Roam |
|---|---|---|
| **Board** | Physical LED board with RFID tiles | None; `mockboard` answers only the startup handshake |
| **Control** | Hand gestures (OpenCV) | Scripts picked and run from the browser |
| **Scoring** | Health and score | None; nothing is written to the leaderboard |

For a quick start, see [`generate-with-bob-instructions.md`](generate-with-bob-instructions.md).

The rover hardware and the Game Service WebSocket routing are unchanged. Modes 1-4 are unchanged, and `services/docker-compose.yml` still expects the real board.

---

## How it works

Free Roam is **spec-driven**. [`specs/free-roam-spec.md`](specs/free-roam-spec.md) defines the calibration constants (`18 ms/cm`, `8 ms/degree`), safety limits (10 s per step, 30 s per script, 150 cm soft boundary) and the script format. Bob reads it and writes a timed `F/B/L/R/S` script (optionally with [light effects](specs/free-roam-lights-spec.md)) to `specs/scripts/`.

```
Describe a trick (Bob IDE, or the browser via bob-bridge -> Bob Shell)
  -> Bob reads the spec and writes specs/scripts/<name>.json
  -> script appears in the browser dropdown (bob-bridge GET /scripts, read at request time)
  -> client sends F/B/L/R/S over WebSocket -> Game Service -> Rover
```

Changing a constant in the spec changes every future script. Scripts added or hand-edited in `specs/scripts/` show up on the next script-list load (reload the page if not) without rebuilding or restarting containers. See [`specs/scripts/README.md`](specs/scripts/README.md) for the schema.

The `bob-bridge` container mounts the repo at `/workspace` **read-only**, with `specs/scripts/` as the only **read-write** path, so Bob can read the spec, rules and skill but can only write scripts.

---

## Setup

1. **Clone and open in Bob IDE.** Bob loads the rover-spec skill from `.bob/skills/rover-spec/SKILL.md`.
   ```bash
   git clone https://github.com/OpenLiberty/space-rover-mission.git
   ```
2. **Add a Bob API key (optional).** Needed only for **Generate a new trick with Bob** in the browser. Create a key at https://bob.ibm.com (API Keys, scope: Inference), then:
   ```bash
   cp services/.env.example services/.env   # set BOB_API_KEY; gitignored, never commit it
   ```
   Without it the stack still starts and every existing script runs; the browser says the key is missing.
3. **Build the images** (needs internet; repeat only when service code changes, not when `specs/` changes):
   ```bash
   cd services
   docker compose -f docker-compose.yml -f docker-compose.freeroam.yml build
   ```

---

## Running

1. **Network.** The rover is only reachable on OL_DEMO, which has no internet. To also reach Bob, connect **Ethernet to OL_DEMO** and **Wi-Fi to a public network**. To run existing scripts only, OL_DEMO alone is enough.
2. **Start the stack.** `docker-compose.freeroam.yml` is layered on the standard file and adds `mockboard` and `bob-bridge`:
   ```bash
   cd services
   docker compose -f docker-compose.yml -f docker-compose.freeroam.yml up -d --build
   ```
   With the plain `docker compose up -d` (standard game), Free Roam is blocked on the start screen because `bob-bridge` is not running.
3. **Play.** Open http://localhost:3000, enter a name, select **Free Roam**, and click **Begin mission**. The screen has:
   - a script dropdown (every script in `specs/scripts/`) with its description
   - **Execute** and **Stop** (Stop halts the rover immediately)
   - **Generate a new trick with Bob**: describe a trick, click **Generate**; the browser calls `bob-bridge` (`POST /generate`), which runs Bob Shell (10-minute timeout) and returns the new script
   - **End mission**, which returns to the home screen
4. **Stop the stack:** `docker compose -f docker-compose.yml -f docker-compose.freeroam.yml down` (from `services/`).

### Authoring in Bob IDE

With the repo open, describe the behaviour in chat (for example _"go forward then do a circle"_, _"do a figure 8"_, _"do a three point turn"_). Bob treats your text only as a movement description, applies the spec constants, and writes only `specs/scripts/<name>.json` ([`.bob/rules/bob-bridge-strict.md`](.bob/rules/bob-bridge-strict.md)). The browser's Generate panel does the same through Bob Shell.

---

## Mock mode (no physical rover)

`docker-compose-test.yml` adds `mockrover` and `mockboard` and points the Game Service at them through environment variables, so `microprofile-config.properties` needs no edit. Layer the Free Roam file on top for `bob-bridge`:

```bash
cd services
docker compose -f docker-compose-test.yml -f docker-compose.freeroam.yml up -d --build
docker logs -f services-mockrover-1      # commands the mock rover receives
```

The mock logs each command as `Message Recieved: F` (the mock's text really is spelled "Recieved"). Use it to check script logic before running on the rover.

---

## Known limitations

- **Movements are approximate.** `18 ms/cm` and `8 ms/degree` are tuned to one rover and surface; floor and battery level change overshoot. If a turn or distance is off, ask Bob to adjust the `durationMs` values (for example lengthen the `L`/`R` step of a circle).
- **No single connection reaches both rover and Bob.** OL_DEMO has no internet. On OL_DEMO Wi-Fi only, the rover works but **Generate** fails; on a public network only, the reverse. Use Ethernet to OL_DEMO plus Wi-Fi to a public network.
- **The Game Service waits forever without a route to the rover.** It connects to `192.168.0.115` on startup, so join OL_DEMO before `docker compose up`.
- **The rover needs the Free Roam firmware.** The Game Service forwards mode `5` to the rover unchanged (`START_GAME` in `GameServer.java`). Firmware that only recognises modes `1`-`4` ignores movement commands and keeps blinking its lights. Flash `devices/space-rover/src/SpaceRover_NodeMCU.ino`, which handles mode `5`.
- **MongoDB is pinned to 4.4.** The old `mongo-java-driver` 3.12 cannot connect to `mongo:latest` (the leaderboard stalls with `Command buildInfo requires authentication` and the game service never reports ready). If you switch versions, clear old data: `docker compose down`, then `rm -rf ~/mongo/data/*`.
