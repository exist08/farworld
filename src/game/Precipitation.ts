import * as THREE from 'three'
import { U } from '../core/uniforms'

const MAX = 9000

/**
 * Rain and snow. A fixed pool of instances wraps endlessly around the camera in the vertex shader, so nothing is
 * spawned, destroyed or even moved on the CPU.
 */
export class Precipitation {
  readonly group = new THREE.Group()
  private rain: THREE.Mesh
  private flakes: THREE.Mesh
  private uni = {
    uTime: U.uTime,
    uDrift: { value: new THREE.Vector3() },
    uFall: { value: new THREE.Vector3(0, -14, 0) },
    uAlpha: { value: 0 },
    uTone: { value: new THREE.Color() },
  }
  private snowUni = { ...this.uni, uAlpha: { value: 0 }, uTone: { value: new THREE.Color() }, uDrift: { value: new THREE.Vector3() } }
  private rainShift = new THREE.Vector3()
  private snowShift = new THREE.Vector3()
  private last = new THREE.Vector3()
  private vel = new THREE.Vector3()
  quality = 1

  constructor() {
    const geo = () => {
      const g = new THREE.InstancedBufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3))
      g.setIndex([0, 1, 2, 0, 2, 3])
      const s = new Float32Array(MAX * 4)
      for (let i = 0; i < s.length; i++) s[i] = Math.random()
      g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4))
      g.instanceCount = 0
      return g
    }
    const common = { transparent: true, depthWrite: false, side: THREE.DoubleSide }
    this.rain = new THREE.Mesh(
      geo(),
      new THREE.ShaderMaterial({
        ...common,
        uniforms: this.uni,
        vertexShader: /* glsl */ `
          attribute vec4 seed; uniform vec3 uDrift; uniform vec3 uFall; varying vec2 vQ; varying float vA;
          const vec3 BOX = vec3(30., 18., 30.);
          void main(){
            vec3 p = mod(seed.xyz * BOX + uDrift * vec3(1., .85 + seed.w * .3, 1.), BOX) - BOX * .5;
            p.y += 4.;
            vec3 dir = normalize(uFall);
            float len = clamp(length(uFall) * .030, .28, 1.5) * (.6 + seed.w * .6);
            vec3 side = normalize(cross(dir, p + vec3(.001)));
            float d = length(p);
            vec3 q = p + dir * position.y * len + side * position.x * mix(.011, .034, clamp(d / 17., 0., 1.));
            vQ = position.xy + .5; vA = smoothstep(17., 9., d) * smoothstep(.6, 2.5, d) * (.5 + .5 * seed.w);
            gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * q, 1.);
          }`,
        fragmentShader: `varying vec2 vQ; varying float vA; uniform float uAlpha; uniform vec3 uTone;
          void main(){ float x = 1. - abs(vQ.x * 2. - 1.); float y = smoothstep(0., .3, vQ.y) * smoothstep(1., .55, vQ.y);
            gl_FragColor = vec4(uTone, x * y * vA * uAlpha * .75);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    )
    this.flakes = new THREE.Mesh(
      geo(),
      new THREE.ShaderMaterial({
        ...common,
        uniforms: this.snowUni,
        vertexShader: /* glsl */ `
          attribute vec4 seed; uniform vec3 uDrift; uniform vec3 uFall; uniform float uTime; varying vec2 vQ; varying float vA;
          const vec3 BOX = vec3(46., 24., 46.);
          void main(){
            vec3 p = mod(seed.xyz * BOX + uDrift * vec3(1., .7 + seed.w * .6, 1.), BOX) - BOX * .5;
            p.y += 4.;
            p.x += sin(uTime * (.7 + seed.w) + seed.x * 40.) * .5; p.z += cos(uTime * (.6 + seed.w) + seed.y * 40.) * .5;
            vec3 vp = mat3(viewMatrix) * p;
            float d = length(p);
            float s = mix(.035, .085, seed.w * seed.w);
            // quick flakes smear along their path across the screen
            vec2 sm = (mat3(viewMatrix) * uFall).xy * .006;
            vec2 q = position.xy * s; q += normalize(sm + 1e-5) * dot(position.xy, normalize(sm + 1e-5)) * min(length(sm), .5);
            vp.xy += q;
            vQ = position.xy * 2.; vA = smoothstep(23., 12., d) * smoothstep(.5, 2., d);
            gl_Position = projectionMatrix * vec4(vp, 1.);
          }`,
        fragmentShader: `varying vec2 vQ; varying float vA; uniform float uAlpha; uniform vec3 uTone;
          void main(){ float a = smoothstep(1., .25, length(vQ)); gl_FragColor = vec4(uTone, a * vA * uAlpha * .85);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    )
    for (const m of [this.rain, this.flakes]) {
      m.frustumCulled = false
      m.renderOrder = 30
      this.group.add(m)
    }
    this.group.name = 'precipitation'
  }

  update(dt: number, cam: THREE.Vector3, rain: number, snow: number, wind: number, tone: THREE.Color) {
    if (dt > 0) {
      this.vel.copy(cam).sub(this.last).divideScalar(dt)
      if (this.vel.lengthSq() > 90 * 90) this.vel.set(0, 0, 0)
    }
    this.last.copy(cam)
    const set = (m: THREE.Mesh, amount: number, shift: THREE.Vector3, fall: THREE.Vector3, uni: typeof this.uni) => {
      m.visible = amount > 0.01
      if (!m.visible) return
      ;(m.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.floor(MAX * amount * this.quality)
      uni.uAlpha.value = Math.min(1, amount * 1.6)
      uni.uTone.value.copy(tone)
      // positions are relative to the camera, so its own movement is folded into the drift
      shift.addScaledVector(fall, dt).addScaledVector(this.vel, -dt)
      uni.uDrift.value.copy(shift)
    }
    set(this.rain, rain, this.rainShift, this.f1.set(wind * 1.1, -15, wind * 0.6), this.uni)
    set(this.flakes, snow, this.snowShift, this.f2.set(wind * 1.6, -1.7, wind * 0.9), this.snowUni)
    this.uni.uFall.value.copy(this.f1).sub(this.vel)
    this.snowUni.uFall.value = this.f3.copy(this.f2).sub(this.vel)
  }
  private f1 = new THREE.Vector3()
  private f2 = new THREE.Vector3()
  private f3 = new THREE.Vector3()

  dispose() {
    for (const m of [this.rain, this.flakes]) {
      m.geometry.dispose()
      ;(m.material as THREE.Material).dispose()
    }
  }
}

const PUFFS = 220

/** Spray, snow powder, dust and tyre smoke: a ring buffer of soft sprites. */
export class Puffs {
  readonly mesh: THREE.Mesh
  private a = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4)
  private c = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4)
  private vel = new Float32Array(PUFFS * 3)
  private life = new Float32Array(PUFFS * 3)
  private pos = new Float64Array(PUFFS * 3)
  private head = 0
  private debt = 0

  constructor() {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.setAttribute('iA', this.a.setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('iC', this.c.setUsage(THREE.DynamicDrawUsage))
    g.instanceCount = PUFFS
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uNoise: U.uNoise },
        vertexShader: `attribute vec4 iA; attribute vec4 iC; varying vec2 vQ; varying vec4 vC; varying float vS;
          void main(){ vQ = position.xy; vC = iC; vS = iA.x * .37 + iA.z * .21; vec4 p = modelViewMatrix * vec4(iA.xyz, 1.); p.xy += position.xy * iA.w; gl_Position = projectionMatrix * p; }`,
        fragmentShader: `uniform sampler2D uNoise; varying vec2 vQ; varying vec4 vC; varying float vS;
          void main(){ float r = length(vQ); float n = texture2D(uNoise, vQ * .16 + floor(vS * 3.) * .13).g;
            float a = smoothstep(1., .1, r + (n - .5) * .7) * vC.a; if (a < .004) discard; gl_FragColor = vec4(vC.rgb, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 28
    this.mesh.name = 'puffs'
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, col: THREE.Color, alpha: number) {
    const i = this.head
    this.head = (i + 1) % PUFFS
    this.pos.set([x, y, z], i * 3)
    this.vel.set([vx, vy, vz], i * 3)
    this.life.set([life, life, size], i * 3)
    ;(this.c.array as Float32Array).set([col.r, col.g, col.b, alpha], i * 4)
  }

  /** Turns a rate per second into a whole number of puffs this frame */
  rate(perSecond: number, dt: number) {
    this.debt += perSecond * dt
    const n = Math.floor(this.debt)
    this.debt -= n
    return Math.min(n, 12)
  }

  update(dt: number, cam: THREE.Vector3) {
    this.mesh.position.set(Math.round(cam.x), 0, Math.round(cam.z))
    const A = this.a.array as Float32Array
    const C = this.c.array as Float32Array
    for (let i = 0; i < PUFFS; i++) {
      const l = this.life[i * 3]
      if (l <= 0) {
        A[i * 4 + 3] = 0
        continue
      }
      this.life[i * 3] = l - dt
      const age = 1 - Math.max(0, l - dt) / this.life[i * 3 + 1]
      const drag = Math.exp(-2.2 * dt)
      for (let k = 0; k < 3; k++) {
        this.vel[i * 3 + k] *= drag
        this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt
      }
      A[i * 4] = this.pos[i * 3] - this.mesh.position.x
      A[i * 4 + 1] = this.pos[i * 3 + 1]
      A[i * 4 + 2] = this.pos[i * 3 + 2] - this.mesh.position.z
      A[i * 4 + 3] = this.life[i * 3 + 2] * (0.35 + 1.5 * age)
      C[i * 4 + 3] *= Math.exp((-2.6 * dt) / this.life[i * 3 + 1])
      if (l - dt <= 0) C[i * 4 + 3] = 0
    }
    this.a.needsUpdate = true
    this.c.needsUpdate = true
  }

  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}
