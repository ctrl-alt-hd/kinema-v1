# Kinema Presets — v0.1.0

Numeric resolution for `slowly`, `medium`, and `fast`. These values are
normative. A conforming compiler must resolve the preset keywords using
exactly these numbers.

## Rates

| Move | slowly | medium | fast | unit |
|---|---|---|---|---|
| push / pull | 0.05 | 0.10 | 0.20 | fraction of distance/s |
| orbit | 10 | 20 | 40 | deg/s |
| pan | 7.5 | 15 | 30 | deg/s |
| tilt | 5 | 10 | 20 | deg/s |
| zoom | 2.5 | 5 | 10 | deg/s (FOV delta) |
| fly / rise / descend | 0.5 | 1.0 | 2.0 | m/s |

- `push` and `pull` rates are applied to the distance from the camera
  to the current look-at target, at the start of the move. `push in
  fast for 2s` reduces the distance by `0.20 × 2 = 0.40` (40%).
- `zoom` rates are applied to the FOV value in degrees. `zoom in fast
  for 2s` reduces FOV by `10 × 2 = 20` degrees.
- `fly`, `rise`, `descend` rates are applied to the Euclidean distance
  between the camera position at move start and the target anchor.

## Clamps

- Minimum distance from camera to target before a relative move: 0.1 m
  (below → warning W002, clamped).
- FOV range: 10–120 degrees (outside → warning W001, clamped).
- Unit scale: 1 unit = 1 meter.

## Defaults

- Default speed for relative moves: `medium`.
- Default FOV if `camera fov` is omitted: 50.
- Default easing: `smoothstep` (the `ease` keyword).

## Easing curves

For normalized progress `t ∈ [0, 1]`:

| Keyword | Formula |
|---|---|
| `ease` (smoothstep) | `t²(3 − 2t)` |
| `linear` | `t` |
| `ease in` | `t³` |
| `ease out` | `1 − (1 − t)³` |
| `snap` | `0` for `t = 0`, `1` for `t > 0` |

In the IR, keywords map to:

| Source | IR |
|---|---|
| `ease` | `"smoothstep"` |
| `linear` | `"linear"` |
| `ease in` | `"ease-in"` |
| `ease out` | `"ease-out"` |
| `snap` | `"snap"` |

## Computed duration example

A camera at `(0, 2, 8)` executing `fly to altar medium` where
`anchor altar at 0 1.5 -3`:

- distance = `√((0−0)² + (2−1.5)² + (8−(−3))²)` = `√(0.25 + 121)` ≈ 11.01 m
- rate = medium fly = 1.0 m/s
- computed duration = `11.01 / 1.0` ≈ 11.01 s

The compiler emits this duration in the IR.
