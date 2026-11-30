# Specs

Markdown specs and rover scripts for Free Roam mode. [`free-roam-spec.md`](free-roam-spec.md) is the source of truth: change a calibration constant there and every future script follows, with no code change.

```
Describe a trick (Bob IDE, or the browser via bob-bridge → Bob Shell)
        ↓
Bob reads free-roam-spec.md and writes a CommandScript to specs/scripts/
        ↓
The script appears in the browser dropdown (bob-bridge serves it at runtime)
        ↓
Execute: browser sends F/B/L/R/S (and light messages) → Game Service → Rover
```

## Authoring a script

Describe the behaviour in plain English, in Bob IDE or the **Generate a new trick with Bob** panel. Bob activates the `rover-spec` skill, reads `.bob/rules/bob-bridge-strict.md` and `free-roam-spec.md`, and writes `specs/scripts/<kebab-name>.json`, the only file it writes. See [`scripts/README.md`](scripts/README.md) for the format and examples.

> _"Do a donut, then move forward for 3 seconds, then do a 180 turn"_ becomes `L` 8640 ms (three spins), `F` 3000 ms and `R` 1440 ms, with an `S` between each and at the end.

## Running it

[`FREE_ROAM.md`](../FREE_ROAM.md) covers setup, the Bob API key, the OL_DEMO network, the no-hardware mock stack and watching the mock rover's logs. Scripts need no rebuild or restart: the client loads the list from bob-bridge at runtime.

## Files

| File | Purpose |
| --- | --- |
| [`free-roam-spec.md`](free-roam-spec.md) | Calibration constants, script format and safety rules Bob reads |
| [`free-roam-lights-spec.md`](free-roam-lights-spec.md) | Optional `lights` timeline: format, LED map, wire protocol, firmware |
| [`TEMPLATE.md`](TEMPLATE.md) | Blank template for new feature specs |
| [`scripts/`](scripts/) | Bob-authored CommandScript JSON files |
