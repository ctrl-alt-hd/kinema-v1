# Kinema in Remotion

**Status: implemented and tested with real Remotion renders** (Remotion 4.0, React 19).

Remotion asks your component what frame N looks like. A Kinema timeline answers exactly that, so a script
drives a Remotion composition directly, whether you draw with HTML and CSS, a canvas, or React Three Fiber.

## Any composition: `useKinema`

```tsx
import { AbsoluteFill, Composition } from "remotion";
import { cssCamera, cssPlace } from "@kinema/runtime";
import { kinemaDurationInFrames, useKinema } from "@kinema/adapter-remotion";

const Shot = () => {
  const sample = useKinema(source);                       // state at the current frame
  const css = cssCamera(sample.camera, { width: 1920, height: 1080 });
  return (
    <AbsoluteFill style={{ perspective: css.perspective, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transformStyle: "preserve-3d", transform: css.transform }}>
        <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transform: cssPlace(sample.objects.card.position!, sample.objects.card.rotation) }}>
          <Card />
        </div>
      </div>
      <div style={{ opacity: sample.lights.key.level / 100 }}>…</div>
    </AbsoluteFill>
  );
};

<Composition id="shot" component={Shot} fps={30} width={1920} height={1080}
  durationInFrames={kinemaDurationInFrames(source, 30)} />
```

The sample is plain numbers. Use any of it for anything: a light's level as an opacity, an object's
position as a 2D offset, the camera for a 3D CSS scene as above.

## React Three Fiber: `KinemaThree`

```tsx
import { ThreeCanvas } from "@remotion/three";
import { KinemaThree } from "@kinema/adapter-remotion/three";

<ThreeCanvas width={width} height={height}>
  <KinemaThree script={source} />
  <mesh name="door">…</mesh>          {/* found by the name the script declares */}
  <pointLight name="key" />
</ThreeCanvas>
```

It directs the canvas's camera and the named objects and lights at every frame.

## Sound and cues

Sound in a video belongs to Remotion's `<Audio>`. `kinemaAudio` says when each sound plays:

```tsx
{kinemaAudio(source, "theme", fps).map(clip => (
  <Sequence key={clip.from} from={clip.from} durationInFrames={clip.durationInFrames}>
    <Audio src={themeUrl} volume={clip.volume} />
  </Sequence>
))}
```

`kinemaMarkers(source, fps)` lists cues and gates as frames. A video cannot pause, so a `wait` does not
stop anything here: the timeline runs straight through it.

## Test

```bash
npm run test:remotion
```

It bundles a small Remotion project, renders stills of a DOM composition and a React Three Fiber
composition at six frames each, finds coloured markers in the pictures, and compares where they are with
where the sampled camera says they must be: the look-at point, a moving object, and a marker on the
object's side that shows its turn. It also checks that a hidden object is absent and that a 2D bar tracks
a light's level. Last run: 45 of 45 checks, every marker within 0.2 px.

Not part of `npm test`: it needs a browser. Set `KINEMA_CHROME` to a Chrome you already have, or let
Remotion fetch its own.

## Until the packages are on npm

The Kinema packages are TypeScript sources that import each other as `./x.js`. A Remotion project that
uses them from a checkout needs this in `remotion.config.ts`:

```ts
Config.overrideWebpackConfig(config => ({
  ...config, resolve: { ...config.resolve, extensionAlias: { ".js": [".ts", ".tsx", ".js"] } },
}));
```
