import * as THREE from 'three'

/** One set of uniforms shared by reference across every material, so weather changes are a handful of writes. */
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.4, 0.5, 0.3).normalize() },
  uFogCol: { value: new THREE.Color(0.6, 0.7, 0.8) },
  uFogSun: { value: new THREE.Color(1, 0.8, 0.6) },
  uFogDen: { value: 0.0002 },
  uFogEnd: { value: 5000 },
  uFogLow: { value: 0 },
  uWet: { value: 0 },
  uSnow: { value: 0 },
  uRain: { value: 0 },
  uWind: { value: 1 },
  uCloudShade: { value: 0.5 },
  uCloudOff: { value: new THREE.Vector2() },
  uNoise: { value: null as THREE.Texture | null },
  uGround: { value: null as THREE.Texture | null },
  uTreeNear: { value: 120 },
  uFarEnd: { value: 1000 },
  /** 0 by day, 1 at night: how brightly signs, windows and lamps shine */
  uNight: { value: 0 },
  /** snow lying on the land because of the season, whatever the weather */
  uSnowRoad: { value: 0 },
}
export type SharedUniforms = typeof U
