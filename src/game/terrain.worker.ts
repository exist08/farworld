/// <reference lib="webworker" />
import type { Country, Season } from '../config/biomes'
import { buildClumps, buildGrass, buildTile, buildVegetation } from './landscape'
import { buildPropsJ } from './props'
import { TerrainField } from './TerrainField'

export type Job =
  | { id: number; type: 'tile'; level: number; x: number; z: number }
  | { id: number; type: 'veg' | 'clump' | 'grass' | 'props'; x: number; z: number }

export interface WorldSpec {
  seed: number
  country: Country
  season: Season
}

let field: TerrainField

self.onmessage = (e: MessageEvent<WorldSpec | Job>) => {
  const m = e.data
  if ('seed' in m) {
    field = new TerrainField(m.seed, m.country, m.season)
    return
  }
  if (m.type === 'tile') {
    const t = buildTile(field, m.level, m.x, m.z)
    self.postMessage({ id: m.id, data: t }, [t.pos.buffer, t.nor.buffer, t.col.buffer, t.spl.buffer] as Transferable[])
    return
  }
  const d =
    m.type === 'props'
      ? field.abroad ? buildPropsJ(field, m.x) : new Float32Array(0)
      : (m.type === 'veg' ? buildVegetation : m.type === 'clump' ? buildClumps : buildGrass)(field, m.x, m.z)
  self.postMessage({ id: m.id, data: d }, [d.buffer] as Transferable[])
}
