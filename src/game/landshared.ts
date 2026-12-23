import { hash2 } from '../core/noise'
import type { TerrainField } from './TerrainField'

/* Helpers the Farworld and Japan landscapes share. */

export const TILE_CELLS = 32
export const TILE_BASE = 64
export const TILE_VERTS = (TILE_CELLS + 1) ** 2 + (TILE_CELLS + 1) * 4
export const VEG_CELL = 64
export const VEG_STRIDE = 10
export const CLUMP_CELL = 256
export const CLUMP_STRIDE = 8
export const GRASS_CELL = 12
export const GRASS_STRIDE = 8
export const GRASS_MAX = 340

export type RGB = [number, number, number]
export const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export const hex = (h: number): RGB => [lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255)]
export const mix3 = (a: RGB, b: RGB, t: number, o: RGB) => {
  o[0] = a[0] + (b[0] - a[0]) * t
  o[1] = a[1] + (b[1] - a[1]) * t
  o[2] = a[2] + (b[2] - a[2]) * t
  return o
}

const VOR = 215
const vor = { e: 0, id: 0 }
/** Fields: a ragged Voronoi pattern. e is the distance to the nearest field edge in metres. */
export function fieldCell(f: TerrainField, x: number, z: number) {
  const qx = x / VOR + 0.22 * f.noise.s2(x / 420, z / 420)
  const qz = z / VOR + 0.22 * f.noise.s2(x / 420 + 50, z / 420)
  const ix = Math.floor(qx)
  const iz = Math.floor(qz)
  let f1 = 9
  let f2 = 9
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++) {
      const dx = ix + a + 0.15 + 0.7 * hash2(ix + a, iz + b, 91) - qx
      const dz = iz + b + 0.15 + 0.7 * hash2(ix + a, iz + b, 92) - qz
      const d = Math.sqrt(dx * dx + dz * dz)
      if (d < f1) {
        f2 = f1
        f1 = d
        vor.id = hash2(ix + a, iz + b, 93)
      } else if (d < f2) f2 = d
    }
  vor.e = (f2 - f1) * VOR * 0.5
  return vor
}

export function slopeAt(f: TerrainField, x: number, z: number, h: number) {
  const a = f.natural(x + 3, z) - f.natural(x - 3, z)
  const b = f.natural(x, z + 3) - f.natural(x, z - 3)
  void h
  return Math.sqrt(a * a + b * b) / 6
}
