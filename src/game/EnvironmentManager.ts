import * as THREE from 'three'
import type { GameTextures } from '../core/textures'
import { Grass } from './Grass'
import type { TerrainField } from './TerrainField'
import { TerrainGenerator } from './TerrainGenerator'
import { Vegetation } from './Vegetation'
import { Water } from './Water'
import type { WorldWorker } from './WorldWorker'

/** The living landscape around the road: ground, lakes, trees and grass. */
export class EnvironmentManager {
  readonly group = new THREE.Group()
  readonly terrain: TerrainGenerator
  readonly vegetation: Vegetation
  readonly grass: Grass
  readonly water: Water

  constructor(readonly field: TerrainField, worker: WorldWorker, renderer: THREE.WebGLRenderer, t: GameTextures) {
    this.terrain = new TerrainGenerator(worker)
    this.vegetation = new Vegetation(worker, renderer, t)
    this.grass = new Grass(worker, t)
    this.water = new Water(t.water)
    this.group.add(this.terrain.group, this.water.mesh, this.vegetation.group, this.grass.mesh)
  }

  update(camera: THREE.PerspectiveCamera, dt: number) {
    const c = camera.position
    this.terrain.update(c.x, c.z)
    this.vegetation.update(camera, dt)
    this.grass.update(c)
    this.water.update(c.x, c.z)
  }

  /** 0..1 while the surroundings of a new place arrive from the worker */
  get readiness() {
    return (this.terrain.ready ? 0.5 : 0) + 0.5 * this.vegetation.readiness
  }

  dispose() {
    this.terrain.dispose()
    this.vegetation.dispose()
    this.grass.dispose()
    this.water.dispose()
  }
}
