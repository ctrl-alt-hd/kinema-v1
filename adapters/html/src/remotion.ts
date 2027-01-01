// The camera for a Remotion video. Bundled (without React or Remotion, which the video already
// has) into kinema/KinemaCamera.js in the video's folder. It uses only Remotion's public hooks, so
// it works in a render, in Remotion Studio and in the Player.

import { createElement, useLayoutEffect, useRef } from "react";
import type { ComponentType } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import type { IR } from "@kinema/compiler";
import { createShot, prepare } from "./attach.js";
import type { Layer, Stage, Thing } from "./attach.js";
import { stageTransform } from "./stage.js";

/** Makes `withKinemaCamera`: wrap a video's component and it is seen through the camera. */
export function makeWrapper(ir: IR, options: { layers: Layer[]; things?: Thing[] }) {
  const shot = createShot(ir, options.layers);
  const wrapped = new WeakMap<ComponentType<any>, ComponentType<any>>();
  return function withKinemaCamera<P extends object>(Video: ComponentType<P>): ComponentType<P> {
    const known = wrapped.get(Video);
    if (known) return known;
    const Stage = (props: P) => {
      const frame = useCurrentFrame();
      const { fps, width, height } = useVideoConfig();
      const ref = useRef<HTMLDivElement>(null);
      // Inside the Kinema studio the studio draws the camera itself, to show moves not saved yet.
      const inStudio = typeof window !== "undefined" && Boolean((window as { __kinemaStudio?: boolean }).__kinemaStudio);
      const size = { width, height };
      const now = shot.at(frame / fps, size);
      // The layers and the things are found once the video has drawn, and moved again on every frame.
      const stage = useRef<Stage | null>(null);
      useLayoutEffect(() => {
        const host = ref.current?.firstElementChild;
        if (!ref.current || !host) return;
        stage.current = prepare(ref.current, host, size, options.layers, options.things ?? [], false);
        return () => { stage.current?.restore(); stage.current = null; };
      }, [width, height]);
      useLayoutEffect(() => { stage.current?.show(now.camera, now.motions); });
      const video = createElement(Video, props);
      if (inStudio) return video;
      return createElement("div", {
        ref, "data-kinema-stage": "",
        style: { position: "absolute", left: 0, top: 0, width, height, transformOrigin: "0 0", transform: stageTransform(now.camera, size) },
      }, video);
    };
    wrapped.set(Video, Stage);
    return Stage;
  };
}
