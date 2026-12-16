import type { Biome } from '../config/biomes'

/** Per-frame numbers for the HUD. Written by the engine, read by a single animation frame loop in the HUD. */
export const telemetry = {
  kmh: 0,
  metres: 0,
  gear: 1,
  rpm: 0,
  reverse: false,
  biome: 'countryside' as Biome,
  /** what the road sign says: the next change of scenery and how far off it is */
  next: 'forest' as Biome,
  nextMetres: 0,
  offRoad: 0,
  fps: 60,
}
