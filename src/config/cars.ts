export const CAR_IDS = ['cyberpunk', 'aston', 'lotus', 'kimera', 'tushek'] as const
export type CarId = (typeof CAR_IDS)[number]

export interface EngineVoice {
  kind: 'combustion' | 'electric'
  cylinders: number
  idle: number
  redline: number
  /** 0 smooth .. 1 ragged */
  growl: number
  tone: number
}

export interface CarSpec {
  id: CarId
  name: string
  blurb: string
  file: string
  credit: { title: string; author: string; url: string; licence: string; licenceUrl: string; commercial: boolean }
  voice: EngineVoice
  /** first-person viewpoint at the foot of the windscreen: x right, y up, z back from the middle of the car */
  eye: [number, number, number]
  /** lamp positions for glows; x is mirrored left and right */
  lamps: { head: [number, number, number]; tail: [number, number, number] }
}

const BY = { licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', commercial: true }
const NC = { licence: 'CC BY-NC-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/', commercial: false }
const DDIAZ = { author: 'Ddiaz Design', ...NC }

/**
 * Adding a car: run its GLB through scripts/prepare-cars.mjs, then describe it here and add its id above.
 * Sizes, wheels and orientation come from the prepared file.
 */
export const CARS: Record<CarId, CarSpec> = {
  cyberpunk: {
    id: 'cyberpunk', name: 'Cyberpunk', blurb: 'Near-silent electric coupe', file: 'cyberpunk.glb',
    credit: { title: 'Cyberpunk car', author: '4d_Bob', url: 'https://sketchfab.com/3d-models/cyberpunk-car-b4301ff99d214d16a7a43708a5866bf0', ...BY },
    voice: { kind: 'electric', cylinders: 0, idle: 500, redline: 14000, growl: 0.1, tone: 1 },
    eye: [0, 1.12, -0.62], lamps: { head: [0.62, 0.52, -2.24], tail: [0.6, 0.72, 2.3] },
  },
  aston: {
    id: 'aston', name: 'Vantage GTE', blurb: 'Endurance racer, turbo V8', file: 'aston.glb',
    credit: { title: '2020 Aston Martin Vantage GTE', url: 'https://sketchfab.com/3d-models/2020-aston-martin-vantage-gte-76701626966347b5ac768fafe7d2602b', ...DDIAZ },
    voice: { kind: 'combustion', cylinders: 8, idle: 900, redline: 7000, growl: 0.7, tone: 0.95 },
    eye: [0, 1.1, -0.7], lamps: { head: [0.74, 0.52, -2.04], tail: [0.6, 0.8, 2.12] },
  },
  lotus: {
    id: 'lotus', name: 'Exige Cup 380', blurb: 'Light, stiff, supercharged V6', file: 'lotus.glb',
    credit: { title: '2017 Lotus Exige Cup 380', url: 'https://sketchfab.com/3d-models/2017-lotus-exige-cup-380-c8229ccea0594fa581cc4d18de3493d8', ...DDIAZ },
    voice: { kind: 'combustion', cylinders: 6, idle: 850, redline: 7200, growl: 0.5, tone: 1.15 },
    eye: [0, 1.06, -0.72], lamps: { head: [0.62, 0.6, -1.76], tail: [0.55, 0.7, 1.92] },
  },
  kimera: {
    id: 'kimera', name: 'EVO37', blurb: 'Rally legend reborn, boosted four', file: 'kimera.glb',
    credit: { title: '2022 Kimera EVO37', url: 'https://sketchfab.com/3d-models/2022-kimera-evo37-d3abf6a409c64c548046f1bf239a36a8', ...DDIAZ },
    voice: { kind: 'combustion', cylinders: 4, idle: 950, redline: 7500, growl: 0.85, tone: 1.1 },
    eye: [0, 1.08, -0.72], lamps: { head: [0.57, 0.5, -1.98], tail: [0.69, 0.67, 1.93] },
  },
  tushek: {
    id: 'tushek', name: 'TS 900 Racer', blurb: 'Carbon track car, screaming V8', file: 'tushek.glb',
    credit: { title: '2022 Tushek TS 900 Racer Pro', url: 'https://sketchfab.com/3d-models/2022-tushek-ts-900-racer-pro-064f555d611a471e86159476571f9d3c', ...DDIAZ },
    voice: { kind: 'combustion', cylinders: 8, idle: 1000, redline: 8600, growl: 0.6, tone: 1.35 },
    eye: [0, 1.1, -0.72], lamps: { head: [0.62, 0.53, -1.76], tail: [0.52, 0.845, 1.92] },
  },
}
