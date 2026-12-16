export const BIOMES = ['countryside', 'forest', 'mountain', 'grassland', 'desert'] as const
export type Biome = (typeof BIOMES)[number]

export const BIOME_LABEL: Record<Biome, string> = {
  countryside: 'Green countryside',
  forest: 'Dense forest',
  mountain: 'Mountain roads',
  grassland: 'Open grasslands',
  desert: 'Desert',
}

/** The order you drive through them. Each stretch is BIOME_LENGTH metres of forward progress. */
export const BIOME_ROUTE: Biome[] = ['countryside', 'forest', 'mountain', 'countryside', 'grassland', 'desert', 'grassland']
export const BIOME_LENGTH = 4200
/** Metres over which one biome fades into the next. */
export const BIOME_BLEND = 1100

export interface BiomeShape {
  /** near-road rolling hills: amplitude (m) and wavelength (m) */
  hills: [number, number][]
  /** dramatic relief away from the road */
  relief: number
  ridged: number
  /** how strongly the land falls away on one side of the road */
  tilt: number
  base: number
  /** road character */
  bend: number
  bendLength: number
}

export const BIOME_SHAPE: Record<Biome, BiomeShape> = {
  countryside: { hills: [[26, 620], [9, 210], [1.3, 60]], relief: 46, ridged: 0.15, tilt: 52, base: 26, bend: 1.0, bendLength: 330 },
  forest: { hills: [[20, 520], [8, 190], [1.6, 46]], relief: 42, ridged: 0.2, tilt: 30, base: 30, bend: 1.05, bendLength: 290 },
  mountain: { hills: [[32, 780], [10, 260], [2.2, 52]], relief: 230, ridged: 1, tilt: 74, base: 42, bend: 1.2, bendLength: 260 },
  grassland: { hills: [[17, 840], [5, 260], [0.8, 60]], relief: 30, ridged: 0, tilt: 24, base: 30, bend: 0.8, bendLength: 520 },
  desert: { hills: [[13, 700], [5, 170], [0.7, 40]], relief: 60, ridged: 0.3, tilt: 14, base: 46, bend: 0.75, bendLength: 600 },
}
