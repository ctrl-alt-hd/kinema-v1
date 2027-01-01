import type { Speed } from "@kinema/parser";

export const PRESETS = {
  push_pull: { slowly: 0.05, medium: 0.10, fast: 0.20 } as Record<Speed, number>,
  orbit:     { slowly: 10,   medium: 20,   fast: 40   } as Record<Speed, number>,
  pan:       { slowly: 7.5,  medium: 15,   fast: 30   } as Record<Speed, number>,
  tilt:      { slowly: 5,    medium: 10,   fast: 20   } as Record<Speed, number>,
  zoom:      { slowly: 2.5,  medium: 5,    fast: 10   } as Record<Speed, number>,
  fly:       { slowly: 0.5,  medium: 1.0,  fast: 2.0  } as Record<Speed, number>,
  slide:     { slowly: 0.5,  medium: 1.0,  fast: 2.0  } as Record<Speed, number>,
  shake:     { slowly: 0.02, medium: 0.05, fast: 0.12 } as Record<Speed, number>,
};

export const DEFAULTS = {
  FOV: 50,
  FOV_MIN: 10,
  FOV_MAX: 120,
  /** Degrees. An orbit stops this close to straight above or below: past it the picture would flip over. */
  ORBIT_MAX_ELEVATION: 89.9,
  MIN_DISTANCE: 0.1,
};
