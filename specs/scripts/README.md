# Rover Scripts

Bob-authored rover scripts for Free Roam mode. Every valid `*.json` file here appears in the browser dropdown. Add or hand-edit scripts freely: bob-bridge reads this folder at request time, so no rebuild or restart is needed (reload the page if a new script doesn't show).

## Format

```json
{
  "name": "string",
  "description": "string",
  "steps": [
    { "command": "F" | "B" | "L" | "R" | "S", "durationMs": number }
  ],
  "lights": [ { "atMs": number, "body": "#RRGGBB", "canopy": "#RRGGBB" } ]
}
```

`lights` is **optional**; omit it for a movement-only script. Its full format is in [`free-roam-lights-spec.md`](../free-roam-lights-spec.md).

| Command | Meaning |
| --- | --- |
| `F` / `B` | Move forward / backward |
| `L` / `R` | Spin left / right in place |
| `S` | Stop (`durationMs: 0`) |

**Stop rule:** put an `S` step between every two consecutive motion steps (`durationMs` 0 by default; non-zero for a pause) and end every script with `{ "command": "S", "durationMs": 0 }`.

Calibration constants (`ms_per_cm` 18, `ms_per_degree` 8, 10 000 ms per step, 30 000 ms per script) are in [`free-roam-spec.md`](../free-roam-spec.md). For example, 50 cm is 900 ms and a 90° turn is 720 ms.

Files are named in kebab-case after the script's `name`. Running a script on the rover is covered in [`FREE_ROAM.md`](../../FREE_ROAM.md).
