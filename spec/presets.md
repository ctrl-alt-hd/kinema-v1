# Kinema Presets

Numeric resolution for `slowly`, `medium` and `fast`. These values are normative: a conforming
compiler uses exactly these numbers.

## Rates

| Statement | slowly | medium | fast | unit |
|---|---|---|---|---|
| push / pull | 0.05 | 0.10 | 0.20 | fraction of distance/s |
| orbit | 10 | 20 | 40 | deg/s |
| pan | 7.5 | 15 | 30 | deg/s |
| tilt | 5 | 10 | 20 | deg/s |
| zoom | 2.5 | 5 | 10 | deg/s (FOV delta) |
| fly / rise / descend | 0.5 | 1.0 | 2.0 | m/s |
| move (object) | 0.5 | 1.0 | 2.0 | m/s |
| spin (object) | 30 | 60 | 120 | deg/s |
| slide | 0.5 | 1.0 | 2.0 | m/s |
| shake | 0.02 | 0.05 | 0.12 | m (amplitude) |

- `push` and `pull` rates apply to the distance from the camera to the look-at target at the start of the
  move. `push in fast for 2s` reduces the distance by `0.20 × 2 = 0.40` (40 %).
- `loop` uses the `orbit` rates: one full circle is 360 degrees, so `loop up around tower fast` takes
  `360 / 40` = 9 s.
- `zoom` rates apply to the field of view. `zoom in fast for 2s` narrows it by `10 × 2 = 20` degrees.
- `fly`, `rise`, `descend` and `move` rates apply to the straight-line distance to the target anchor. A
  camera at `(0, 2, 8)` with `anchor altar at 0 1.5 -3` is `√(0² + 0.5² + 11²)` ≈ 11.01 m away, so
  `fly to altar medium` takes `11.01 / 1.0` ≈ 11.01 s.

## Fixed shapes

- Gravity, for `fall to` and `drop`: 9.81 m/s².
- `bounce`: first hop 0.3 m high; one hop per 0.5 s.
- `wobble`: first swing 15 degrees; one swing per 0.5 s.

Lights and sounds have no speed presets: `dim`, `brighten` and `fade` always state a target and a duration.

## Ranges and clamps

- Minimum distance from camera to target before a relative move: 0.1 m (below → W002, clamped).
- Height angle of a camera during an orbit, seen from the anchor: −89.9 to 89.9 degrees (outside → W005, clamped).
- FOV: 10–120 degrees (outside → W001, clamped).
- Light level: 0–400 % of the light's authored intensity (outside → W003, clamped).
- Sound volume: 0–100 % (outside → W003, clamped).
- Object size: 0–1000 % of the size the world gave the object (outside → W003, clamped).
- Unit scale: 1 unit = 1 meter.

## Defaults

- FOV if `camera fov` is omitted: 50.
- Light level if `light <name>` has no `at`: 100 %.
- Sound volume if `sound <name>` has no `at`: 100 %.
- Objects are visible unless hidden, and at 100 % size.
- Scene transition if none is stated: `cut`.
- Easing: `smoothstep` (the `ease` keyword).

## Easing curves

For normalized progress `t ∈ [0, 1]`:

| Keyword | IR | Formula |
|---|---|---|
| `ease` | `"smoothstep"` | `t²(3 − 2t)` |
| `linear` | `"linear"` | `t` |
| `ease in` | `"ease-in"` | `t³` |
| `ease out` | `"ease-out"` | `1 − (1 − t)³` |
| `snap` | `"snap"` | `0` for `t = 0`, `1` for `t > 0` |
