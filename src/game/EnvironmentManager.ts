import * as THREE from 'three'
import type { GameTextures } from '../core/textures'
import { Grass } from './Grass'
import { Structures } from './Structures'
import type { TerrainField } from './TerrainField'
import { TerrainGenerator } from './TerrainGenerator'
import { Vegetation } from './Vegetation'
import { Water } from './Water'
import type { WorldWorker } from './WorldWorker'

/** The living landscape around the road: ground, lakes, trees, grass, and the buildings outside Farworld. */
export class EnvironmentManager {
  readonly group = new THREE.Group()
  readonly terrain: TerrainGenerator
  readonly vegetation: Vegetation
  readonly grass: Grass
  readonly water: Water
  readonly structures: Structures
  /** the car's place along the road, for streaming what lines it */
  roadIndex = 0
  private signs: THREE.Texture[]

  constructor(public field: TerrainField, worker: WorldWorker, renderer: THREE.WebGLRenderer, t: GameTextures) {
    this.terrain = new TerrainGenerator(worker)
    this.vegetation = new Vegetation(worker, renderer, t)
    this.grass = new Grass(worker, t)
    this.water = new Water(t.water)
    this.structures = new Structures(worker, t.signs)
    this.signs = [t.signs, t.signsKo]
    this.structures.setSigns(this.signs[field.korea ? 1 : 0])
    this.structures.enabled = field.abroad
    this.group.add(this.terrain.group, this.water.mesh, this.vegetation.group, this.grass.mesh, this.structures.group)
  }

  update(camera: THREE.PerspectiveCamera, dt: number) {
    const c = camera.position
    this.terrain.update(c.x, c.z)
    this.vegetation.update(camera, dt)
    this.grass.update(c)
    this.water.update(c.x, c.z)
    this.structures.update(camera, this.roadIndex)
  }

  /** A new world: everything streamed so far belonged to the old one. */
  rebind(field: TerrainField, worker: WorldWorker) {
    this.field = field
    this.terrain.rebind(worker)
    this.vegetation.rebind(worker)
    this.grass.rebind(worker)
    this.structures.rebind(worker)
    this.structures.setSigns(this.signs[field.korea ? 1 : 0])
    this.structures.enabled = field.abroad
  }

  /** Posts, trunks and walls near a point, for collisions */
  obstacles(x: number, z: number, r: number, hit: (x: number, z: number, radius: number) => void) {
    this.vegetation.obstacles(x, z, r, hit)
    this.structures.obstacles(x, z, r, hit)
  }

  /** 0..1 while the surroundings of a new place arrive from the worker */
  get readiness() {
    return (this.terrain.ready ? 0.5 : 0) + 0.5 * Math.min(this.vegetation.readiness, this.structures.readiness)
  }

  dispose() {
    this.terrain.dispose()
    this.vegetation.dispose()
    this.grass.dispose()
    this.water.dispose()
    this.structures.dispose()
  }
}
