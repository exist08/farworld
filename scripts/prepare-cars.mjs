/*
 * Turns downloaded car models into game-ready ones.
 *
 *   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
 *   node scripts/prepare-cars.mjs models public/assets/models
 *
 * Every output file has the same layout, which is all the game relies on:
 *   body                          everything that does not turn
 *   wheel_fl|fr|rl|rr             a pivot at the wheel's centre, steered by the game
 *     wheel_xx_spin               tyre and rim, rolled by the game
 *     wheel_xx_hub                brake calliper: steers but does not roll
 * Units are metres, the nose points down -z, the tyres touch y = 0.
 */
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRMaterialsClearcoat } from '@gltf-transform/extensions'
import { dedup, join, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const [src = 'models', out = 'public/assets/models'] = process.argv.slice(2)

const CARS = [
  { file: 'cyberpunk_car.glb', to: 'cyberpunk.glb', length: 4.7, flip: false, split: { x: [60, 114], z: 144.5, r: 46 }, texture: 2048 },
  { file: '2020_aston_martin_vantage_gte.glb', to: 'aston.glb', length: 4.75, flip: true, ratio: 0.34, texture: 1024, livery: 2048 },
  { file: '2017_lotus_exige_cup_380.glb', to: 'lotus.glb', length: 4.08, flip: true, texture: 1024 },
  { file: '2022_kimera_evo37.glb', to: 'kimera.glb', length: 4.06, flip: true, ratio: 0.32, texture: 1024 },
  { file: '2022_tushek_ts_900_racer_pro.glb', to: 'tushek.glb', length: 4.48, flip: true, texture: 1024 },
]

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })

/** Wheel and brake parts by the naming schemes these models use. */
const part = (name) => {
  if (/(^|\/)(wheel_(FL|FR|RL|RR)_|3DWheel )/i.test(name)) return 'spin'
  if (/rotor/i.test(name)) return 'spin'
  if (/calli?per|brake_logo/i.test(name)) return 'hub'
  return 'body'
}
/** Additive glow cards and lower levels of detail: the game draws its own lamps. */
const unwanted = (name) => /additive|alphaadd|_glow_/i.test(name)

function tidyMaterial(doc, m, coat) {
  const n = m.getName()
  // transmission would make three.js draw the whole world twice; plain tinted glass looks the same at speed
  for (const e of ['KHR_materials_transmission', 'KHR_materials_specular', 'KHR_materials_clearcoat', 'KHR_materials_emissive_strength']) m.setExtension(e, null)
  const paint = /paint/i.test(n)
  const glass = /glass|window/i.test(n) && m.getAlphaMode() === 'BLEND'
  if (glass) {
    const c = m.getBaseColorFactor()
    const lens = /light|red|yellow/i.test(n)
    m.setBaseColorFactor([c[0], c[1], c[2], lens ? Math.min(0.45, c[3] + 0.1) : 0.62]).setRoughnessFactor(0.04).setMetallicFactor(0)
  } else if (m.getAlphaMode() === 'BLEND') {
    // decals, grilles and trim: cut-outs sort correctly and cast proper shadows
    m.setAlphaMode('MASK').setAlphaCutoff(0.42)
  }
  if (/glass_window_black|window_black/i.test(n)) m.setRoughnessFactor(0.12).setMetallicFactor(0)
  if (paint) {
    const e = coat.createClearcoat().setClearcoatFactor(1).setClearcoatRoughnessFactor(0.04)
    m.setExtension('KHR_materials_clearcoat', e).setRoughnessFactor(Math.max(0.34, m.getRoughnessFactor())).setMetallicFactor(Math.min(0.55, m.getMetallicFactor()))
  }
  if (/tire|3DWheel/i.test(n)) m.setRoughnessFactor(Math.max(0.5, m.getRoughnessFactor()))
  if (/chrome|aluminium/i.test(n)) m.setRoughnessFactor(Math.max(0.12, m.getRoughnessFactor()))
  if (/plastic_dull|chassis|Base_/i.test(n)) m.setMetallicFactor(Math.min(0.25, m.getMetallicFactor()))
  m.setEmissiveFactor(m.getEmissiveTexture() ? [1, 1, 1] : [0, 0, 0])
}

/** Copies triangles into a fresh primitive in game space, relative to an origin. */
function bake(doc, buf, prim, M, N, origin, pick) {
  const P = prim.getAttribute('POSITION')
  const idx = prim.getIndices()?.getArray() ?? Uint32Array.from({ length: P.getCount() }, (_, i) => i)
  const map = new Map()
  const tris = []
  for (let t = 0; t < idx.length; t += 3) {
    if (pick && !pick(idx[t])) continue
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k]
      if (!map.has(v)) map.set(v, map.size)
      tris.push(map.get(v))
    }
  }
  if (!tris.length) return null
  const q = doc.createPrimitive().setMaterial(prim.getMaterial())
  q.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(tris)).setBuffer(buf))
  for (const sem of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1']) {
    const a = prim.getAttribute(sem)
    if (!a) continue
    const s = a.getElementSize()
    const arr = new Float32Array(map.size * s)
    const e = []
    for (const [from, to] of map) {
      a.getElement(from, e)
      if (sem === 'POSITION') for (let i = 0; i < 3; i++) arr[to * 3 + i] = M[i] * e[0] + M[4 + i] * e[1] + M[8 + i] * e[2] + M[12 + i] - origin[i]
      else if (sem === 'NORMAL') {
        const n = [0, 1, 2].map((i) => N[i] * e[0] + N[4 + i] * e[1] + N[8 + i] * e[2])
        const l = Math.hypot(...n) || 1
        for (let i = 0; i < 3; i++) arr[to * 3 + i] = n[i] / l
      } else for (let i = 0; i < s; i++) arr[to * s + i] = e[i]
    }
    q.setAttribute(sem, doc.createAccessor().setType(a.getType()).setArray(arr).setBuffer(buf))
  }
  // a mirrored matrix turns faces inside out
  const det = M[0] * (M[5] * M[10] - M[9] * M[6]) - M[4] * (M[1] * M[10] - M[9] * M[2]) + M[8] * (M[1] * M[6] - M[5] * M[2])
  if (det < 0) {
    const a = q.getIndices().getArray()
    for (let t = 0; t < a.length; t += 3) [a[t + 1], a[t + 2]] = [a[t + 2], a[t + 1]]
  }
  return q
}

const mul = (a, b) => {
  const o = new Array(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
  return o
}

/** Connected pieces of a mesh, for models whose wheels were never separated. */
function pieces(prim, M) {
  const P = prim.getAttribute('POSITION')
  const n = P.getCount()
  const par = Int32Array.from({ length: n }, (_, i) => i)
  const find = (a) => {
    while (par[a] !== a) a = par[a] = par[par[a]]
    return a
  }
  const seen = new Map()
  const W = []
  const e = []
  for (let i = 0; i < n; i++) {
    P.getElement(i, e)
    const w = [0, 1, 2].map((k) => M[k] * e[0] + M[4 + k] * e[1] + M[8 + k] * e[2] + M[12 + k])
    W.push(w)
    const key = w.map((x) => Math.round(x * 50)).join()
    if (seen.has(key)) par[find(i)] = find(seen.get(key))
    else seen.set(key, i)
  }
  const idx = prim.getIndices().getArray()
  for (let t = 0; t < idx.length; t += 3) for (const k of [1, 2]) par[find(idx[t + k])] = find(idx[t])
  const box = new Map()
  for (let i = 0; i < n; i++) {
    const r = find(i)
    const b = box.get(r) ?? { a: [1e9, 1e9, 1e9], b: [-1e9, -1e9, -1e9] }
    for (let k = 0; k < 3; k++) {
      b.a[k] = Math.min(b.a[k], W[i][k])
      b.b[k] = Math.max(b.b[k], W[i][k])
    }
    box.set(r, b)
  }
  return { of: (i) => find(i), box }
}

const bounds = (prims) => {
  const a = [1e9, 1e9, 1e9]
  const b = [-1e9, -1e9, -1e9]
  const e = []
  for (const p of prims) {
    const P = p.getAttribute('POSITION')
    for (let i = 0; i < P.getCount(); i++) {
      P.getElement(i, e)
      for (let k = 0; k < 3; k++) {
        a[k] = Math.min(a[k], e[k])
        b[k] = Math.max(b[k], e[k])
      }
    }
  }
  return { a, b }
}

await mkdir(out, { recursive: true })
for (const car of CARS) {
  const from = path.join(src, car.file)
  const doc = await io.read(from)
  const root = doc.getRoot()
  const credit = root.getAsset().extras
  root.listAnimations().forEach((a) => a.dispose())
  root.listSkins().forEach((s) => s.dispose())
  const coat = doc.createExtension(KHRMaterialsClearcoat)
  root.listMaterials().forEach((m) => tidyMaterial(doc, m, coat))
  const buf = root.listBuffers()[0]
  const scene = root.listScenes()[0]

  // world-space list of every part
  const parts = []
  scene.traverse((n) => {
    if (!n.getMesh()) return
    const names = [n.getName()]
    for (let p = n.getParentNode(); p; p = p.getParentNode()) names.push(p.getName())
    const name = names.join('/')
    if (unwanted(name)) return
    for (const prim of n.getMesh().listPrimitives()) parts.push({ name, prim, M: n.getWorldMatrix() })
  })

  // scale to real length, turn the nose to -z
  const all = bounds(parts.map((p) => bake(doc, buf, p.prim, p.M, p.M, [0, 0, 0])))
  const s = car.length / (all.b[2] - all.a[2])
  const f = car.flip ? -1 : 1
  const centre = [(all.a[0] + all.b[0]) / 2, all.a[1], (all.a[2] + all.b[2]) / 2]
  const norm = [s * f, 0, 0, 0, 0, s, 0, 0, 0, 0, s * f, 0, -centre[0] * s * f, -centre[1] * s, -centre[2] * s * f, 1]

  const bins = { body: [], ...Object.fromEntries(['fl', 'fr', 'rl', 'rr'].flatMap((w) => [[`${w}_spin`, []], [`${w}_hub`, []]])) }
  const corner = (x, z) => (z < 0 ? 'f' : 'r') + (x < 0 ? 'l' : 'r')
  for (const p of parts) {
    const M = mul(norm, p.M)
    if (car.split) {
      const { x, z, r } = car.split
      const pc = pieces(p.prim, p.M)
      const isWheel = (b) => {
        const c = b.a.map((v, i) => (v + b.b[i]) / 2)
        return Math.abs(c[0]) > x[0] && Math.abs(c[0]) < x[1] && Math.abs(Math.abs(c[2]) - z) < 3 && Math.max(b.b[1] - b.a[1], b.b[2] - b.a[2]) < r * 2 && Math.abs(b.b[1] - b.a[1] - (b.b[2] - b.a[2])) < 4
      }
      for (const w of ['fl', 'fr', 'rl', 'rr'])
        bins[`${w}_spin`].push(bake(doc, buf, p.prim, M, M, [0, 0, 0], (i) => {
          const b = pc.box.get(pc.of(i))
          const cx = (b.a[0] + b.b[0]) / 2 - centre[0]
          const cz = (b.a[2] + b.b[2]) / 2 - centre[2]
          return isWheel(b) && corner(cx * f, cz * f) === w
        }))
      bins.body.push(bake(doc, buf, p.prim, M, M, [0, 0, 0], (i) => !isWheel(pc.box.get(pc.of(i)))))
      continue
    }
    const q = bake(doc, buf, p.prim, M, M, [0, 0, 0])
    const kind = part(p.name)
    if (kind === 'body') bins.body.push(q)
    else {
      const b = bounds([q])
      bins[`${corner(b.a[0] + b.b[0], b.a[2] + b.b[2])}_${kind}`].push(q)
    }
  }

  // rebuild the scene in the game's layout
  for (const n of scene.listChildren()) scene.removeChild(n)
  const add = (parent, name, prims, origin) => {
    const list = prims.filter(Boolean)
    if (!list.length) return
    for (const q of list) {
      const P = q.getAttribute('POSITION')
      const a = P.getArray()
      for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) a[i + k] -= origin[k]
      P.setArray(a)
    }
    const mesh = doc.createMesh(name)
    list.forEach((q) => mesh.addPrimitive(q))
    // meshes hang off their own node, so compression can rescale it without touching the pivots
    parent.addChild(doc.createNode(name).addChild(doc.createNode(`${name}_mesh`).setMesh(mesh)))
  }
  const top = doc.createNode('car')
  scene.addChild(top)
  add(top, 'body', bins.body, [0, 0, 0])
  const info = []
  for (const w of ['fl', 'fr', 'rl', 'rr']) {
    const b = bounds(bins[`${w}_spin`].filter(Boolean))
    const o = b.a.map((v, i) => (v + b.b[i]) / 2)
    const pivot = doc.createNode(`wheel_${w}`).setTranslation(o)
    top.addChild(pivot)
    add(pivot, `wheel_${w}_spin`, bins[`${w}_spin`], o)
    add(pivot, `wheel_${w}_hub`, bins[`${w}_hub`], o)
    info.push(`${w} ${o.map((v) => v.toFixed(2)).join(',')} r${((b.b[1] - b.a[1]) / 2).toFixed(3)}`)
  }

  await doc.transform(prune({ keepExtras: true }), dedup(), weld())
  if (car.ratio) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: car.ratio, error: 0.0012 }))
  await doc.transform(
    join({ keepNamed: true }),
    prune({ keepExtras: true }),
    // normal maps show every compression block in a reflection, so they are kept almost lossless
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [car.texture, car.texture], quality: 80, nearLossless: true, slots: /normal/i }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [car.texture, car.texture], quality: 86, slots: car.livery ? /^(?!baseColor)(?!.*normal).*$/i : /^(?!.*normal).*$/i }),
    ...(car.livery ? [textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [car.livery, car.livery], quality: 86, slots: /baseColorTexture/ })] : []),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  )
  root.getAsset().extras = credit
  const to = path.join(out, car.to)
  await io.write(to, doc)
  const tris = root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + p.getIndices().getCount() / 3, 0), 0)
  const draws = root.listMeshes().reduce((n, m) => n + m.listPrimitives().length, 0)
  console.log(`${car.to}: ${((await stat(from)).size / 1e6).toFixed(1)} -> ${((await stat(to)).size / 1e6).toFixed(1)} MB, ${Math.round(tris)} triangles, ${draws} draws, ${root.listTextures().length} textures\n   ${info.join(' | ')}\n   ${credit?.title} by ${credit?.author}, ${credit?.license}`)
}
