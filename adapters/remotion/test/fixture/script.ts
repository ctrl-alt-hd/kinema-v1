export const WIDTH = 640;
export const HEIGHT = 360;
export const FPS = 30;
export const SCRIPT = `scene "one"
anchor seat at 0 2 8
anchor center at 0 1 0
anchor floor at -3 0 2
anchor shelf at 2 2 1
object crate at floor
light key at 20%
sound theme at 50%
camera fov 40
camera at seat
camera look at center
play theme
orbit around center medium for 4s
meanwhile move crate to shelf for 4s
meanwhile spin crate slowly for 4s linear
meanwhile brighten key to 100% for 4s
cue arrived
fade theme to 0% for 1s
stop theme
hide crate
push in fast for 1s
`;
/** A white marker fixed to the crate, half a meter along its own x axis: it shows which way the crate is turned. */
export const ARM = 0.5;
