// Scripts the playground can load. Each one exercises a specific part of the
// compiler and player. "straight-down", "tilt-past-vertical" and
// "anchor-override" surface known limits on purpose; the last three use the
// draft 1.0 statements and the objects, lights and sounds of the playground world.

export interface Preset {
  id: string;
  label: string;
  source: string;
  /** Anchor overrides passed to KinemaPlayer.create({ anchors }). */
  anchors?: Record<string, [number, number, number]>;
}

const stage = `anchor door   at 0 1.6 8
anchor statue at 0 1.6 0

camera fov 50
camera at door
camera look at statue
`;

export const PRESETS: Preset[] = [
  {
    id: "gallery",
    label: "Gallery (canonical example)",
    source: `scene "gallery"
world "./worlds/gallery.js"

anchor entrance at 0 2 8
anchor center at 0 1 0
anchor altar at 0 1.5 -3
anchor balcony at 0 5 0

camera fov 55
camera at entrance
keep center centered

orbit around center slowly for 6s
push in fast for 2s
rise to balcony medium
hold for 1s
no cuts
`,
  },
  {
    id: "pan",
    label: "Pan",
    source: `# Pan: local yaw. The camera stays put; the look-at point swings around it.
scene "pan"

${stage}
pan left medium for 3s
pan right fast for 3s linear
pan left medium for 3s ease out
hold for 1s
`,
  },
  {
    id: "tilt",
    label: "Tilt",
    source: `# Tilt: local pitch. The camera stays put; the look-at point rises and falls.
scene "tilt"

${stage}
tilt up medium for 3s
tilt down fast for 3s linear
tilt up medium for 3s ease out
hold for 1s
`,
  },
  {
    id: "push",
    label: "Push / pull",
    source: `# Push and pull: dolly along the look-at axis, in percent of the distance.
# The last push would pass the statue, so it stops 0.1 m short (warning W002).
scene "push"

${stage}
push in slowly for 4s
pull out fast for 2s ease in
push in fast for 6s linear
hold for 1s
`,
  },
  {
    id: "straight-down",
    label: "Straight down (known limit)",
    source: `# Known limit: once the camera is directly above its target, position,
# target and FOV are still exact, but roll is not defined by the spec.
scene "straight-down"

anchor door at 0 1.6 8
anchor statue at 0 1.6 0
anchor above at 0 9 0

camera fov 50
camera at door
camera look at statue

rise to above for 4s
hold for 2s
descend to door for 4s
`,
  },
  {
    id: "tilt-past-vertical",
    label: "Tilt past vertical (known limit)",
    source: `# Known limit: tilt is not clamped. 120 degrees of tilt carries the
# look-at point over the top of the camera.
scene "tilt-past-vertical"

${stage}
tilt up fast for 6s linear
hold for 2s
`,
  },
  {
    id: "anchor-override",
    label: "Anchor override (known limit)",
    source: `# The player is created with overrides for "statue" and "perch".
# Positions follow the overrides; durations stay as compiled, so the
# flight to "perch" covers a different distance in the same time.
scene "anchor-override"

anchor door at 0 1.6 8
anchor statue at 0 1.6 0
anchor perch at 4 3 4

camera fov 50
camera at door
camera look at statue

orbit around statue medium for 4s
fly to perch medium
hold for 1s
`,
    anchors: { statue: [3, 1.6, -2], perch: [-6, 5, 2] },
  },
  {
    id: "v1-reveal",
    label: "1.0: reveal (objects, lights, sound together)",
    source: `scene "reveal"

anchor entrance at 0 1.6 8
anchor center at 0 1.6 0
anchor shelf at 2.5 0.4 2
anchor front at 2.5 0.4 5

object statue
object crate at shelf
object orb
light key at 15%
light spot at 0%
sound hum at 40%
sound chime

camera fov 50
camera at entrance
camera look at center

play hum
push in slowly for 4s
meanwhile brighten key to 100% for 4s
meanwhile move crate to front for 3s ease out
brighten spot to 100% for 1s
meanwhile play chime
meanwhile hide orb
orbit around center medium for 6s
meanwhile spin statue slowly for 6s
meanwhile zoom in slowly for 6s
meanwhile fade hum to 0% for 6s
stop hum
`,
  },
  {
    id: "v1-wait",
    label: "1.0: wait for a signal, then continue",
    source: `scene "press to continue"

anchor entrance at 0 1.6 8
anchor center at 0 1.6 0

light key at 30%
light spot at 0%
sound chime

camera at entrance
camera look at center

push in slowly for 3s
cue ready
wait for click
brighten spot to 150% for 1s
meanwhile play chime
cue lit
pull out medium for 3s
meanwhile brighten key to 100% for 3s
`,
  },
  {
    id: "v1-scenes",
    label: "1.0: two scenes with a fade",
    source: `scene "wide"

anchor entrance at 0 2 8
anchor center at 0 1.6 0

sound theme at 50%

camera at entrance
camera look at center

play theme
orbit around center slowly for 5s
fade theme to 0% for 1s

scene "close"
transition fade for 1.5s

anchor center at 0 1.9 0
anchor low at 2 0.6 3
anchor high at 2 3 3

object statue
light key at 40%

camera fov 35
camera at low
camera look at center
no cuts

rise to high for 5s
meanwhile brighten key to 120% for 5s
meanwhile spin statue slowly for 5s
`,
  },
];
