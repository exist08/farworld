/* Plant kinds shared by the worker (placement) and the main thread (models). Farworld's eleven keep their numbers. */

export const KIND = {
  oak: 0, maple: 1, birch: 2, spruce: 3, pine: 4, cactus: 5, bush: 6, fern: 7, dry: 8, rock: 9, slab: 10,
  sakura: 11, sakuraLeaf: 12, shidare: 13, bamboo: 14, kuromatsu: 15, sugi: 16, momiji: 17, ginkgo: 18, sakuraBare: 19, momijiBare: 20,
  sasa: 21, tsutsuji: 22,
} as const

/** Farworld's tree kinds are 0..4; kept for the code that only knows Farworld */
export const TREE_KINDS = 5
export const ALL_KINDS = Object.keys(KIND).length

/** Kinds that are trees: drawn as billboards far away and solid to the car */
export const IS_TREE: boolean[] = Array.from({ length: ALL_KINDS }, (_, k) => k < 5 || (k >= 11 && k <= 20))
/** Each tree kind's row of four views in the billboard atlas */
export const TREE_SLOT: number[] = Array.from({ length: ALL_KINDS }, (_, k) => (k < 5 ? k : k >= 11 && k <= 20 ? k - 6 : -1))
export const TREE_SLOTS = 15
/** Which foliage texture a kind's leaf cards use */
export const BLOSSOM_MAP: boolean[] = Array.from({ length: ALL_KINDS }, (_, k) => k >= 11)

/** Japanese places, by index into BIOMES */
export const J = { sakura: 5, fuji: 6, bamboo: 7, kyoto: 8, tokyo: 9, satoyama: 10 } as const

/** Buildings and roadside objects, by model */
export const PROP = {
  toriiS: 0, toriiL: 1, toro: 2, hokora: 3, shrine: 4, pagoda: 5, gate: 6, machiya: 7, house: 8, farmhouse: 9,
  vending: 10, pole: 11, wire: 12, lamp: 13, guide: 14, sign: 15, track: 16, signal: 17, deck: 18,
  shop: 19, tower: 20, flats: 21, konbini: 22, neonV: 23, neonH: 24, screen: 25, chochin: 26, street: 27, wall: 28, kura: 29,
  kyotoLamp: 30,
  // South Korea
  hanok: 31, dolwall: 32, pavilion: 33, iljumun: 34, stupa: 35, tinHouse: 36, vinyl: 37, pots: 38, apt: 39, aptNo: 40, hall: 41,
} as const
export const PROPS = Object.keys(PROP).length
/** Floats per prop record: kind, x, y, z, rotation, sx, sy, sz, r, g, b, variant */
export const PROP_STRIDE = 12
