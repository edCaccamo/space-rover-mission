# Free Roam Rover Lights Spec

## Feature Name

Free Roam Rover Lights

## Game Mode ID

5 (extends Free Roam; no new mode ID). The rover firmware has a native Free Roam state, so the Game Service sends mode `5` to the rover unchanged.

## Description

A Free Roam script can **optionally** set the colour of every rover LED, plus the headlight and tail lights, on its own timeline alongside the movement steps. Scripts without lights are valid and behave as before.

## Board Required

no. Only the rover's lights are involved.

---

## Light Inventory

Source: `devices/space-rover/src/SpaceRover_Teensy.ino`, the only sketch that drives rover lights.

| Output | Code | Scripts can set |
| --- | --- | --- |
| Body ring (6 LEDs) | `leds[0]`..`leds[5]` (WS2811, pin 6, `RGB` order) | any colour, per LED |
| Canopy | `leds[6]` (same chain) | any colour |
| Headlight | pin 7, `digitalWrite` | on / off |
| Tail lights | pin 5, `digitalWrite` in Free Roam | on / off |

Only the ring and canopy have colour. The game board's NeoPixels are out of scope.

---

## LED Positions

Scripts address the ring by **position**, not strip index, so a re-wired strip needs no script changes. Positions run clockwise seen from above, starting at the rear point. "Left" and "right" are the rover's own.

```
                 rear (0)
   rear-right (5)         rear-left (1)
                [canopy]
  front-right (4)        front-left (2)
                front (3)
          v headlight / drive direction v
```

| Position | Name | Aliases Bob should recognise |
| --- | --- | --- |
| 0 | `rear` | back, behind |
| 1 | `rear-left` | back left |
| 2 | `front-left` | left front |
| 3 | `front` | nose, head, ahead |
| 4 | `front-right` | right front |
| 5 | `rear-right` | back right |

Groups Bob expands into per-position values: `all` 0-5, `front` 2-4, `rear` 5,0,1, `left` 1,2, `right` 4,5, `sides` 1,2,4,5, `poles` 0,3.

### Position to strip-index map

The ring's chain order is not recorded anywhere, so the map is **unverified** and defaults to identity (position `n` is strip index `n`, canopy is 6). It lives in the Game Service (`io.openliberty.rover.led_map`, default `0,1,2,3,4,5`, overridable with the `io_openliberty_rover_led_map` env var), so fixing it needs no reflash.

**Calibration** (once after flashing): run a script that lights positions 0-5 one at a time in different colours with the headlight pointing toward you, and compare against the diagram. Fix the map if a position is wrong. Also check that `#FF0000` looks red (colour order) and `#FFFF00` is not greenish.

---

## Script Format

A script may carry an **optional** top-level `lights` array: a timeline on the same clock as the steps. Steps are unchanged.

```json
{
  "name": "string",
  "description": "string",
  "steps":  [ { "command": "F" | "B" | "L" | "R" | "S", "durationMs": number } ],
  "lights": [
    {
      "atMs": number,
      "body":      Colour | [Colour or "keep" x 6],
      "canopy":    Colour,
      "headlight": "on" | "off" | "default",
      "taillight": "on" | "off" | "default"
    }
  ]
}
```

`Colour` is `"#RRGGBB"`, `"off"` or `"default"`.

Rules (enforced by the bob-bridge validator):

1. `atMs` is milliseconds from script start, the same clock as the steps. A light can change mid-step.
2. Each event has an integer `atMs` and at least one of `body`, `canopy`, `headlight`, `taillight`. No other keys.
3. `atMs` is strictly increasing, at least 100 ms apart, and less than the total step duration. At most 60 events.
4. If a light event and a step start at the same instant, the light is sent first.
5. `body` as a string sets all six LEDs. As an array it needs exactly 6 entries in position order; `"keep"` leaves that LED unchanged and is valid only there.
6. Values latch until a later event changes them. "Colour for N ms" is two events.
7. `"off"` is black (or off). `"default"` restores the Free Roam baseline look per LED, so it is not the same as `"off"`.
8. The client resets all lights (`light|*|DEF`) when a script ends or Stop is pressed, so scripts need not turn lights off.
9. To show lights while parked, use a wait step `{ "command": "S", "durationMs": N }` with `N > 0`. Waits count toward the 10 000 ms step and 30 000 ms script caps.
10. The stop rule is unchanged: an `S` step between every two motion steps (0 ms unless a pause is wanted) and `{ "command": "S", "durationMs": 0 }` at the end. Lights have no stop command; they change only at their `atMs` events.

The 100 ms spacing and 60-event cap protect the WebSocket and serial link; tune them after testing on the rover.

### Example

Drive forward with a green ring, pulse the canopy white mid-drive, then spin with alternating orange LEDs:

```json
{
  "name": "Green Run With White Pulse",
  "description": "Drive forward with a green ring, pulse the canopy white, then spin with alternating orange LEDs.",
  "steps": [
    { "command": "F", "durationMs": 3000 },
    { "command": "S", "durationMs": 0 },
    { "command": "L", "durationMs": 2880 },
    { "command": "S", "durationMs": 0 }
  ],
  "lights": [
    { "atMs": 0,    "body": "#00FF00" },
    { "atMs": 1000, "canopy": "#FFFFFF" },
    { "atMs": 1300, "canopy": "off" },
    { "atMs": 3000, "body": ["#FFA500", "off", "#FFA500", "off", "#FFA500", "off"] }
  ]
}
```

### Colours

Scripts use hex, never names. Common names for Bob: red `#FF0000`, orange `#FFA500`, yellow `#FFFF00` (may look greenish on WS2811), green `#00FF00`, cyan `#00FFFF`, violet `#7F00FF`, blue `#0000FF`, magenta `#FF00FF`, white `#FFFFFF`, pink `#FF69B4`. Any other colour becomes the nearest `#RRGGBB`.

Ring and canopy brightness is capped at 128/255 in Free Roam, so `#FFFFFF` shows at about half. Scripts cannot change the cap; use darker hex values to dim (for example `#000080`).

### Authoring Guide for Bob

- Pick the shape from the request: "make it green" is one event at `atMs: 0`; "front red, back blue" is a `body` array from the named groups; chases, pulses and blinks are several events (a blink alternates a colour with `"off"`).
- Step `i` starts at the sum of the earlier steps' `durationMs`. Put `atMs` inside a step's span to change a light during it.
- Use 250-500 ms per frame so effects are visible.
- For lights-only shows, add a wait step long enough to hold the last frame.
- If a request needs something unsupported (fades, blink rates, brightness, extra LEDs), say so and produce the nearest achievable script.

---

## Validation (bob-bridge)

`services/bob-bridge/validator.js` exports `validate(script)` returning `{ valid, errors }`, with each error naming the step or event index.

- `GET /scripts` adds `valid` and `errors` to each script. The client disables Execute for an invalid script and shows the errors.
- `POST /generate` returns the errors instead of a success response for an invalid script.
- Movement rules: keys are exactly `name`, `description`, `steps` (plus `lights`); `name` and `description` are non-empty strings; each step has `command` in `F B L R S` and a non-negative integer `durationMs`; no step over 10 000 ms and total at most 30 000 ms; the stop rule holds.
- Light rules are the numbered rules above.

The client trusts the bridge's `valid` flag instead of keeping its own copy of the rules.

---

## Wire Protocol

All hops use the existing text framing. New messages must not start with a character the NodeMCU already matches (`1`-`5`, `F`, `B`, `L`, `R`, `S`), so the WebSocket prefix is `C`.

| Zone | Meaning |
| --- | --- |
| `0`-`5` | Ring LED (script **position** from the browser, **strip index** after the Game Service) |
| `B` / `K` | All six ring LEDs / canopy (strip index 6) |
| `H` / `T` | Headlight / tail lights |
| `*` | All zones |

| Value | For zones | Meaning |
| --- | --- | --- |
| `RRGGBB` | `0`-`5`, `B`, `K` | hex, no `#`; `000000` is off |
| `1` / `0` | `H`, `T` | on / off |
| `DEF` | any | restore the baseline |

| Hop | Format |
| --- | --- |
| Browser to Game Service | `light\|<z>\|<value>`, one message per field in an event, sent at its `atMs` (`body: "#RRGGBB"` is `light\|B\|RRGGBB`, `canopy` is `K`, array entries are `0`-`5`, `"keep"` is not sent, reset is `light\|*\|DEF`) |
| Game Service to NodeMCU (WebSocket) | `C\|<z>\|<value>`, at most 10 characters |
| NodeMCU to Teensy (serial) | `<LT\|<z>\|<value>>`, within the existing 32-byte `numChars` buffer |

The Game Service validates strictly (zone `^[0-5BKHT*]$`; value six hex digits, `0`, `1` or `DEF`) so nothing can inject `<`, `>` or extra `|` into the serial stream, and the Teensy validates again. Messages apply immediately and independently. `light` is valid only in `GAME_STARTED`, like a direction.

---

## Native Mode 5 (rover firmware)

Both boards were changed additively, guarded by a Free Roam flag, so modes 1-4 keep their code paths.

- **NodeMCU:** a `'5'` start sets `isGameStarted` and sends `<FR>` to the Teensy. A `C|...` frame is forwarded as `<LT|...>` only when the game has started.
- **Teensy:** `<FR>` sets `isGameModeFreeRoam`, applies the baseline and the brightness cap. In `loop()` a Free Roam game runs `renderFreeRoam()` (no RFID reads, no planet animations) and the existing game-started body is untouched inside `else`. Light messages update a buffer and set a dirty flag so the strip is only re-shown when something changed. `<GE>` clears the flag and restores full brightness.
- Standby, wifi and websocket states and the red error state keep their behaviour and priority over the baseline.
- Motor code is unchanged. Lights go only to the Teensy, which is why they can change mid-drive.

### Brightness cap

`FR_BRIGHTNESS 128` (50%) applies to the ring and canopy in Free Roam and is restored to 255 on `<GE>`. Scripts cannot raise or lower it. The headlight and tail lights are digital outputs and are unaffected. As an unmeasured estimate, 7 LEDs at 255 draw about 420 mA, and about 210 mA at 128.

### Baseline look

Shown when Free Roam starts, and whenever an output is `"default"` or reset:

| Zone | Baseline |
| --- | --- |
| Ring positions 1, 3, 5 (rear-left, **front**, rear-right) | violet `#7F00FF` |
| Ring positions 0, 2, 4 | off |
| Canopy | white |
| Headlight, tail lights | on |

The three lit LEDs form a triangle pointing at the front, so the rover looks like it is pointing the way it will drive. No other rover state lights a fixed three-LED pattern, a white canopy while running, or violet. The values are firmware constants (`FR_RING_ODD`, `FR_RING_EVEN`, `FR_CANOPY`); the Game Service and client only ever send `DEF`. `"body": "default"` restores each LED to its own baseline value, not all violet.

---

## Regression Guard

Modes 1-4 must behave as before. Do not edit the NodeMCU motor functions, the Teensy RFID, planet-capture, damage, standby, wifi, websocket and error lighting, or `SpaceRover_Arduino.ino`.

Before flashing, tag the current sketches (for example `rover-firmware-pre-lights`) so the old firmware can be restored, and confirm the repo sketches match what is on the rover (speeds, WiFi settings, IP `192.168.0.115`).

| Check after flashing | Expected |
| --- | --- |
| Power-on and standby | Unchanged: red blink, rainbow breathe, standby blink |
| Modes 1-4 | Game-started look, RFID capture and damage flash unchanged; keyboard drive speeds and turns unchanged |
| Free Roam start | Violet arrowhead, white canopy, headlight on, brightness at the cap |
| Movement-only Free Roam scripts | Run as before with the baseline on throughout |
| Stop or end of script | Lights return to baseline |
| End game or disconnect | Back to standby; the next standard game is full brightness |

---

## Safety Rules

- Lights must not extend the run time or defeat the stop rule; the 10 000 ms step and 30 000 ms script caps apply to waits too.
- The client resets lights on completion and on Stop.
- The Game Service, the Teensy and the bridge each validate their own input.
- The Teensy leaves Free Roam on game end or WebSocket disconnect.

---

## Open Items

**Verify on the real rover**

- Ring chain order (calibration above), colour order and yellow, and which sketch is fitted (README says Teensy 4.1; `SpaceRover_Arduino.ino` is an older variant without pin 5).
- Power: measure current at full white at 128, and check `FastLED.setMaxPowerInVoltsAndMilliamps` works on the Teensy before relying on it.
- Throughput: run the busiest allowed script (60 events, 100 ms apart) and confirm no frames drop.
- Left and right in the diagram assume the rover faces down the page like the schematic.

**Later**

- Firmware-side fades and blinks instead of many events.
- A capability flag in the rover's connect message so the UI can warn when old firmware silently drops `C|...` frames.
- Re-prompt Bob once with the errors when it writes an invalid script.
- A short dead time (20-50 ms) between motion steps, or firmware that zeroes the opposite motor pins so scripts can drop the `S` steps. The `S` rule exists because each NodeMCU move function writes only its own pins and only `stopRover` zeroes all four (upstream V3 firmware behaviour). Either change affects every mode and needs its own regression test.
- Check how the dead-reckoning boundary check and Execute state behave for a lights-only script.
