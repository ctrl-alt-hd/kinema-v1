// Kinema for Remotion compositions drawn with React Three Fiber (@remotion/three).
//
//   <ThreeCanvas width={width} height={height}>
//     <KinemaThree script={source} />
//     <mesh name="door">…</mesh>            // found by the name the script declares
//   </ThreeCanvas>
//
// It directs the canvas's own camera and the objects and lights the script
// declares, at the current Remotion frame. Sound belongs to Remotion's <Audio>:
// see kinemaAudio.

import { useEffect, useLayoutEffect, useMemo } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { useThree } from "@react-three/fiber";
import { attachToThree } from "@kinema/runtime-three";
import type { AnchorMap } from "@kinema/runtime";
import type { Script } from "./index.js";

export interface KinemaThreeProps {
  script: Script;
  anchors?: AnchorMap;
  /** Called once with the declared names the scene does not have, e.g. ["light key"]. */
  onUnbound?(names: readonly string[]): void;
}

export function KinemaThree({ script, anchors, onUnbound }: KinemaThreeProps): null {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const camera = useThree(state => state.camera);
  const scene = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);

  // Bound after the first commit, when the named objects exist in the scene.
  const attachment = useMemo(() => ({ current: null as ReturnType<typeof attachToThree> | null }), [script, anchors, camera, scene]);
  useLayoutEffect(() => {
    if (!attachment.current) {
      attachment.current = attachToThree(script, { camera: camera as any, scene }, { anchors });
      onUnbound?.(attachment.current.unbound);
    }
    attachment.current.apply(attachment.current.timeline.sampleFrame(frame, fps));
    invalidate();
  });
  useEffect(() => () => { attachment.current?.restore(); attachment.current = null; }, [attachment]);
  return null;
}
