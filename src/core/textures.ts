import * as THREE from 'three'
import { Noise } from './noise'
import { U } from './uniforms'

const BASE = `${import.meta.env.BASE_URL}assets/textures/`

export interface GameTextures {
  roadAlbedo: THREE.Texture
  roadNormal: THREE.Texture
  wallAlbedo: THREE.Texture
  wallNormal: THREE.Texture
  bark: THREE.Texture
  foliage: THREE.Texture
  grass: THREE.Texture
  water: THREE.Texture
  /** Japan's leaf and blossom cards */
  blossom: THREE.Texture
  /** shop signs, road signs and the like, in Japanese */
  signs: THREE.Texture
  /** the same set of signs in Korean, laid out identically */
  signsKo: THREE.Texture
}

async function image(name: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = `${BASE}${name}.webp`
  try {
    await img.decode()
  } catch {
    throw new Error(`Texture "${name}.webp" could not be loaded.`)
  }
  return img
}

function tex(img: HTMLImageElement, srgb: boolean, repeat = true, aniso = 8) {
  const t = new THREE.Texture(img)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  t.anisotropy = aniso
  t.needsUpdate = true
  return t
}

/** Packs four greyscale ground textures into the channels of one, so the terrain needs a single sampler. */
function pack(imgs: HTMLImageElement[]) {
  const n = imgs[0].naturalWidth
  const cv = document.createElement('canvas')
  cv.width = cv.height = n
  const g = cv.getContext('2d', { willReadFrequently: true })!
  const out = new Uint8Array(n * n * 4)
  imgs.forEach((im, c) => {
    g.drawImage(im, 0, 0, n, n)
    const d = g.getImageData(0, 0, n, n).data
    for (let i = 0; i < n * n; i++) out[i * 4 + c] = d[i * 4]
  })
  const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** Tileable value noise: R broad fbm, G fine fbm, B ridged wisps, A white */
function noiseTexture() {
  const N = 256
  const rnd = new Noise(99)
  const lattice = (p: number, s: number) => {
    const g = new Float32Array(p * p)
    for (let i = 0; i < g.length; i++) g[i] = 0.5 + 0.5 * rnd.s2(i * 7.13 + s * 91.7, s * 3.1 + i * 0.37)
    return g
  }
  const layer = (per: number, oct: number, seed: number) => {
    const o = new Float32Array(N * N)
    let amp = 1
    let sum = 0
    for (let k = 0; k < oct; k++) {
      const p = per << k
      const L = lattice(p, seed + k)
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const fx = (x / N) * p
          const fy = (y / N) * p
          const ix = Math.floor(fx)
          const iy = Math.floor(fy)
          let u = fx - ix
          let v = fy - iy
          u = u * u * (3 - 2 * u)
          v = v * v * (3 - 2 * v)
          const a = L[(iy % p) * p + (ix % p)]
          const b = L[(iy % p) * p + ((ix + 1) % p)]
          const c = L[((iy + 1) % p) * p + (ix % p)]
          const d = L[((iy + 1) % p) * p + ((ix + 1) % p)]
          o[y * N + x] += amp * (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v)
        }
      sum += amp
      amp *= 0.52
    }
    let lo = 1e9
    let hi = -1e9
    for (const q of o) {
      lo = Math.min(lo, q)
      hi = Math.max(hi, q)
    }
    return o.map((q) => (q - lo) / (hi - lo))
  }
  const r = layer(4, 6, 1)
  const g = layer(16, 4, 20)
  const b = layer(8, 5, 40)
  const px = new Uint8Array(N * N * 4)
  for (let i = 0; i < N * N; i++) {
    px[i * 4] = r[i] * 255
    px[i * 4 + 1] = g[i] * 255
    px[i * 4 + 2] = (1 - Math.abs(b[i] * 2 - 1)) * 255
    px[i * 4 + 3] = Math.random() * 255
  }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  // ripples for lakes, from the same noise
  const w = new Uint8Array(N * N * 4)
  const H = (x: number, y: number) => {
    const q = ((y + N) % N) * N + ((x + N) % N)
    return g[q] * 0.7 + b[q] * 0.6
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (H(x - 1, y) - H(x + 1, y)) * 3.2
      const dy = (H(x, y - 1) - H(x, y + 1)) * 3.2
      const l = 1 / Math.hypot(dx, dy, 1)
      const q = (y * N + x) * 4
      w[q] = (dx * l * 0.5 + 0.5) * 255
      w[q + 1] = (dy * l * 0.5 + 0.5) * 255
      w[q + 2] = (l * 0.5 + 0.5) * 255
      w[q + 3] = 255
    }
  const wt = new THREE.DataTexture(w, N, N, THREE.RGBAFormat)
  wt.wrapS = wt.wrapT = THREE.RepeatWrapping
  wt.generateMipmaps = true
  wt.minFilter = THREE.LinearMipmapLinearFilter
  wt.magFilter = THREE.LinearFilter
  wt.anisotropy = 8
  wt.needsUpdate = true
  return { noise: t, water: wt }
}

export async function loadTextures(onProgress: (f: number) => void): Promise<GameTextures> {
  const names = [
    'ground_grass', 'ground_rock', 'ground_sand', 'ground_litter',
    'road_albedo', 'road_normal', 'wall_albedo', 'wall_normal', 'bark', 'foliage', 'grass', 'blossom', 'signs_ja', 'signs_ko',
  ]
  let done = 0
  const im = await Promise.all(
    names.map(async (n) => {
      const i = await image(n)
      onProgress(++done / names.length)
      return i
    }),
  )
  const n = noiseTexture()
  U.uNoise.value = n.noise
  U.uGround.value = pack(im.slice(0, 4))
  return {
    roadAlbedo: tex(im[4], false, true, 16),
    roadNormal: tex(im[5], false, true, 8),
    wallAlbedo: tex(im[6], true),
    wallNormal: tex(im[7], false),
    bark: tex(im[8], true, true, 4),
    foliage: tex(im[9], false, false, 4),
    grass: tex(im[10], false, false, 4),
    water: n.water,
    blossom: tex(im[11], false, false, 4),
    signs: tex(im[12], true, false, 8),
    signsKo: tex(im[13], true, false, 8),
  }
}
