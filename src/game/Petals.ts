import * as THREE from 'three'
import { U } from '../core/uniforms'

const MAX = 3200

/**
 * Falling cherry petals in spring and maple leaves in autumn. Like the rain, a fixed pool wraps around the
 * camera in the vertex shader; the wind carries the whole cloud, and each petal tumbles and flutters on its own.
 */
export class Petals {
  readonly mesh: THREE.Mesh
  private uni = {
    uTime: U.uTime,
    uShift: { value: new THREE.Vector3() },
    uSize: { value: 0.05 },
    uColA: { value: new THREE.Color() },
    uColB: { value: new THREE.Color() },
    uLight: { value: 1 },
    uFogDen: U.uFogDen,
    uFogCol: U.uFogCol,
  }
  private drift = new THREE.Vector3()
  /** 0..1 how many are falling */
  amount = 0
  private shown = 0
  quality = 1

  constructor() {
    const g = new THREE.InstancedBufferGeometry()
    // a petal: a notched oval made of two triangles fanned from the base
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.5, 0, 0.42, 0.05, 0, 0.2, 0.5, 0, 0, 0.36, 0, -0.2, 0.5, 0, -0.42, 0.05, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5])
    const s = new Float32Array(MAX * 4)
    for (let i = 0; i < s.length; i++) s[i] = Math.random()
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4))
    g.instanceCount = 0
    const m = new THREE.ShaderMaterial({
      uniforms: this.uni,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 seed;
        uniform float uTime; uniform vec3 uShift; uniform float uSize; uniform float uFogDen;
        varying float vT; varying float vShade; varying float vFog;
        const vec3 BOX = vec3(36., 14., 36.);
        mat3 rot(vec3 a){
          vec3 s = sin(a), c = cos(a);
          return mat3(c.y * c.z, c.y * s.z, -s.y, s.x * s.y * c.z - c.x * s.z, s.x * s.y * s.z + c.x * c.z, s.x * c.y, c.x * s.y * c.z + s.x * s.z, c.x * s.y * s.z - s.x * c.z, c.x * c.y);
        }
        void main(){
          float t = uTime * (.7 + seed.w * .6) + seed.x * 40.;
          // flutter: a slow swing and a quick wobble
          vec3 sway = vec3(sin(t * .9 + seed.y * 6.) * .8, sin(t * 1.7) * .15, cos(t * .7 + seed.z * 6.) * .8);
          vec3 p = mod(seed.xyz * BOX + uShift * (.75 + seed.w * .5) + sway, BOX) - BOX * .5;
          p.y += 3.5;
          float d = length(p);
          mat3 R = rot(vec3(t * 2.1 + seed.y * 9., t * 1.3 + seed.z * 9., t * 1.7));
          vec3 q = R * (position * uSize * (.75 + .5 * seed.w));
          vec3 n = R * vec3(0., 0., 1.);
          vShade = .55 + .45 * abs(n.y);
          vT = seed.w;
          vFog = 1. - exp(-uFogDen * d * 3.);
          // thin out near the edge of the box so the wrap never shows
          float fade = smoothstep(18., 11., length(p.xz)) * smoothstep(.4, 1.2, d);
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (p + q * fade), 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColA; uniform vec3 uColB; uniform float uLight; uniform vec3 uFogCol;
        varying float vT; varying float vShade; varying float vFog;
        void main(){
          vec3 c = mix(uColA, uColB, vT) * vShade * uLight;
          gl_FragColor = vec4(mix(c, uFogCol, vFog), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new THREE.Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.name = 'petals'
  }

  /** spring: pale pink petals; autumn: red and gold leaves */
  setKind(kind: 'petals' | 'leaves') {
    if (kind === 'petals') {
      this.uni.uColA.value.setRGB(0.86, 0.64, 0.7)
      this.uni.uColB.value.setRGB(0.95, 0.86, 0.88)
      this.uni.uSize.value = 0.045
    } else {
      this.uni.uColA.value.setRGB(0.62, 0.09, 0.03)
      this.uni.uColB.value.setRGB(0.78, 0.48, 0.05)
      this.uni.uSize.value = 0.075
    }
  }

  /** wind: strength from the weather; car speed adds a gust as you push through */
  update(dt: number, camera: THREE.Vector3, wind: number, light: number) {
    this.shown += (this.amount - this.shown) * Math.min(1, dt * 0.8)
    const n = Math.round(MAX * this.quality * Math.min(1, this.shown))
    ;(this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n
    this.mesh.visible = n > 8
    if (!this.mesh.visible) return
    // fall slowly, drift with the wind; the box follows the camera, so subtract its motion
    this.drift.x += dt * (1.1 + 0.9 * wind)
    this.drift.y -= dt * 0.75
    this.drift.z += dt * (0.5 + 0.5 * wind)
    this.uni.uShift.value.copy(this.drift).sub(camera)
    this.uni.uLight.value = light
  }

  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}
