/* Places to drive through. Farworld's five come first and keep their indices, so its world is unchanged. */
export const BIOMES = [
  'countryside', 'forest', 'mountain', 'grassland', 'desert',
  'sakura', 'fuji', 'bamboo', 'kyoto', 'tokyo', 'satoyama',
] as const
export type Biome = (typeof BIOMES)[number]

export const COUNTRIES = ['farworld', 'japan'] as const
export type Country = (typeof COUNTRIES)[number]
export const COUNTRY_LABEL: Record<Country, string> = { farworld: 'Farworld', japan: 'Japan' }

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const
export type Season = (typeof SEASONS)[number]
export const SEASON_LABEL: Record<Season, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' }
/** Countries whose plants change with the seasons. */
export const HAS_SEASONS: Record<Country, boolean> = { farworld: false, japan: true }

export const BIOME_LABEL: Record<Biome, string> = {
  countryside: 'Green countryside',
  forest: 'Dense forest',
  mountain: 'Mountain roads',
  grassland: 'Open grasslands',
  desert: 'Desert',
  sakura: 'Cherry blossom season',
  fuji: 'Mount Fuji',
  bamboo: 'Bamboo forest',
  kyoto: 'Kyoto streets',
  tokyo: 'Tokyo neon city',
  satoyama: 'Countryside',
}

export const BIOME_ABOUT: Partial<Record<Biome, string>> = {
  countryside: 'Rolling hills, lakes, stone walls and fences.',
  forest: 'Pines and autumn trees close to the road.',
  mountain: 'Steeper climbs, pines and rocky peaks.',
  grassland: 'Dry grass, scattered trees and wide views.',
  desert: 'Sand, cacti and red rock.',
  sakura: 'Cherry trees arch over the road and petals drift across it.',
  fuji: 'Lakes, pines and red gates below a snow-capped volcano.',
  bamboo: 'Tall bamboo, cedars, stone lanterns and a tunnel of gates.',
  kyoto: 'Wooden townhouses, lanterns and temple gates on stone streets.',
  tokyo: 'Shop signs, side streets and neon that comes alive at night.',
  satoyama: 'Rice paddies, farmhouses, rail crossings and village shrines.',
}

/** Places in each country, in menu order. */
export const COUNTRY_BIOMES: Record<Country, Biome[]> = {
  farworld: ['countryside', 'forest', 'mountain', 'grassland', 'desert'],
  japan: ['sakura', 'fuji', 'bamboo', 'kyoto', 'tokyo', 'satoyama'],
}

/** The order you drive through them. Each stretch is BIOME_LENGTH metres of forward progress. */
export const BIOME_ROUTE: Biome[] = ['countryside', 'forest', 'mountain', 'countryside', 'grassland', 'desert', 'grassland']
export const ROUTES: Record<Country, Biome[]> = {
  farworld: BIOME_ROUTE,
  japan: ['sakura', 'fuji', 'satoyama', 'bamboo', 'kyoto', 'sakura', 'satoyama', 'tokyo', 'satoyama'],
}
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
  sakura: { hills: [[16, 600], [6, 220], [0.9, 60]], relief: 38, ridged: 0.1, tilt: 34, base: 24, bend: 0.95, bendLength: 340 },
  fuji: { hills: [[20, 700], [7, 240], [1.1, 60]], relief: 60, ridged: 0.3, tilt: 58, base: 20, bend: 1.1, bendLength: 300 },
  bamboo: { hills: [[22, 520], [9, 190], [1.6, 46]], relief: 95, ridged: 0.45, tilt: 36, base: 34, bend: 1.18, bendLength: 260 },
  kyoto: { hills: [[7, 760], [2.5, 260], [0.35, 60]], relief: 70, ridged: 0.35, tilt: 14, base: 20, bend: 0.62, bendLength: 430 },
  tokyo: { hills: [[2.2, 950], [0.7, 320]], relief: 0, ridged: 0, tilt: 0, base: 13, bend: 0.5, bendLength: 560 },
  satoyama: { hills: [[11, 640], [4, 220], [0.6, 60]], relief: 92, ridged: 0.3, tilt: 26, base: 18, bend: 0.9, bendLength: 360 },
}
