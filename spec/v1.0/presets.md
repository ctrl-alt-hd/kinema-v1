# Kinema Presets — v1.0.0 (draft)

Numeric resolution for `slowly`, `medium` and `fast`. These values are normative. The camera rows are
unchanged from v0.1.0.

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

## Fixed shapes

- Gravity, for `fall to` and `drop`: 9.81 m/s².
- `bounce`: first hop 0.3 m high; one hop per 0.5 s.
- `wobble`: first swing 15 degrees; one swing per 0.5 s.

Lights and sounds have no speed presets: `dim`, `brighten` and `fade` always state a target and a duration.

## Ranges and clamps

- Minimum distance from camera to target before a relative move: 0.1 m (below → W002, clamped).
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

Unchanged from v0.1.0. For normalized progress `t ∈ [0, 1]`:

| Keyword | IR | Formula |
|---|---|---|
| `ease` | `"smoothstep"` | `t²(3 − 2t)` |
| `linear` | `"linear"` | `t` |
| `ease in` | `"ease-in"` | `t³` |
| `ease out` | `"ease-out"` | `1 − (1 − t)³` |
| `snap` | `"snap"` | `0` for `t = 0`, `1` for `t > 0` |
