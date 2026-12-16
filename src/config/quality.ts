export const QUALITIES = ['low', 'medium', 'high', 'ultra'] as const
export type Quality = (typeof QUALITIES)[number]

export interface QualityPreset {
  dpr: number
  /** most pixels to draw, in millions, whatever the screen size */
  megapixels: number
  treeNear: number
  treeRange: number
  grassReach: number
  grassPerCell: number
  particles: number
}

export const PRESETS: Record<Quality, QualityPreset> = {
  low: { dpr: 1, megapixels: 1.6, treeNear: 62, treeRange: 560, grassReach: 34, grassPerCell: 110, particles: 0.4 },
  medium: { dpr: 1.25, megapixels: 2.6, treeNear: 88, treeRange: 760, grassReach: 52, grassPerCell: 190, particles: 0.7 },
  high: { dpr: 1.75, megapixels: 4.6, treeNear: 120, treeRange: 1000, grassReach: 72, grassPerCell: 270, particles: 1 },
  ultra: { dpr: 2, megapixels: 8.5, treeNear: 170, treeRange: 1350, grassReach: 98, grassPerCell: 340, particles: 1 },
}

export const SHADOWS = ['off', 'low', 'medium', 'high'] as const
export type ShadowQuality = (typeof SHADOWS)[number]
/** shadow map size, and half the width in metres that it covers */
export const SHADOW_PRESETS: Record<ShadowQuality, [number, number]> = {
  off: [0, 40],
  low: [1024, 42],
  medium: [2048, 64],
  high: [4096, 92],
}
