// A Remotion project used only by the render test: one composition drawn with DOM and CSS, one with
// React Three Fiber. Each shows a red marker at the anchor the camera looks at, a green one on the
// crate and a white one fixed to the crate's side, so the test can find them in the rendered picture.
import { AbsoluteFill, Composition, registerRoot } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { cssCamera, cssPlace } from "@kinema/runtime";
import { kinemaDurationInFrames, useKinema } from "../../src/index.js";
import { KinemaThree } from "../../src/three.js";
import { ARM, FPS, HEIGHT, SCRIPT, WIDTH } from "./script.js";

const dot = (color: string, turned?: string) => <div style={{ width: 12, height: 12, margin: "-6px 0 0 -6px", borderRadius: 6, background: color, transform: turned }} />;
const place = (at: readonly [number, number, number], turn = 0) =>
  ({ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transformStyle: "preserve-3d", transform: cssPlace(at, turn) }) as const;

const Dom = () => {
  const sample = useKinema(SCRIPT);
  const css = cssCamera(sample.camera, { width: WIDTH, height: HEIGHT });
  const crate = sample.objects.crate;
  return (
    <AbsoluteFill style={{ background: "#000", perspective: css.perspective, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transformStyle: "preserve-3d", transform: css.transform }}>
        {/* Two crossed discs: one of them is never seen edge-on, where a browser may draw too little of it. */}
        <div style={place([0, 1, 0])}>{dot("#f00")}</div>
        <div style={place([0, 1, 0])}>{dot("#f00", "rotateY(90deg)")}</div>
        {crate.visible && crate.position ? (
          <div style={place(crate.position, crate.rotation)}>
            {dot("#0f0")}
            <div style={place([ARM, 0, 0])}>{dot("#fff")}</div>
          </div>
        ) : null}
      </div>
      {/* The key light's level drives a 2D bar, to show a non-3D use of the same sample. */}
      <div style={{ position: "absolute", left: 0, bottom: 0, height: 10, width: sample.lights.key.level * 2, background: "#00f" }} />
    </AbsoluteFill>
  );
};

const ball = (color: string) => (
  <>
    <sphereGeometry args={[0.06]} />
    <meshBasicMaterial color={color} toneMapped={false} />
  </>
);
const Three = () => (
  <ThreeCanvas width={WIDTH} height={HEIGHT} style={{ background: "#000" }} camera={{ near: 0.05, far: 100 }}>
    <KinemaThree script={SCRIPT} />
    <mesh position={[0, 1, 0]}>{ball("#f00")}</mesh>
    <mesh name="crate" position={[-3, 0, 2]}>
      {ball("#0f0")}
      <mesh position={[ARM, 0, 0]}>{ball("#fff")}</mesh>
    </mesh>
    <pointLight name="key" intensity={2} />
  </ThreeCanvas>
);

const frames = kinemaDurationInFrames(SCRIPT, FPS);
registerRoot(() => (
  <>
    <Composition id="dom" component={Dom} width={WIDTH} height={HEIGHT} fps={FPS} durationInFrames={frames} />
    <Composition id="three" component={Three} width={WIDTH} height={HEIGHT} fps={FPS} durationInFrames={frames} />
  </>
));
