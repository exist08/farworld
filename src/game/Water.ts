import * as THREE from 'three'
import { patch } from '../core/shaders'
import { U } from '../core/uniforms'

/** Lakes: one plane at sea level that follows the camera. */
export class Water {
  readonly mesh: THREE.Mesh
  readonly material: THREE.MeshStandardMaterial

  constructor(normals: THREE.Texture) {
    this.material = new THREE.MeshStandardMaterial({ color: 0x0d2c38, roughness: 0.12, metalness: 0.0 })
    patch(this.material, 'water', {
      uniforms: { uWaterN: { value: normals } },
      fdecl: 'uniform sampler2D uWaterN;',
      frag: [
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
          {
            float wd = length(vViewPosition);
            vec2 p = vWP.xz;
            vec2 n1 = texture2D(uWaterN, p / 23. + uTime * vec2(.012, .018)).xy - .5;
            vec2 n2 = texture2D(uWaterN, p.yx / 71. - uTime * vec2(.006, .009)).xy - .5;
            vec2 n3 = texture2D(uWaterN, p / 7.3 + uTime * vec2(-.03, .022)).xy - .5;
            vec2 n = (n1 * .5 + n2 * .8 + n3 * .35 * (1. - smoothstep(40., 200., wd))) * mix(.34, .06, smoothstep(150., 2500., wd)) * (1. + uRain) * (1. - .85 * uSnow);
            normal = normalize((viewMatrix * vec4(normalize(vec3(n.x, 1., n.y)), 0.)).xyz);
          }`,
        ],
        [
          '#include <map_fragment>',
          `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .70, .78) * (.8 + .3 * texture2D(uNoise, vWP.xz / 90.).r), uSnow * .9);`,
        ],
        ['#include <roughnessmap_fragment>', `float roughnessFactor = mix(roughness, .55, uSnow);`],
      ],
    })
    const g = new THREE.PlaneGeometry(1, 1)
    g.rotateX(-Math.PI / 2)
    this.mesh = new THREE.Mesh(g, this.material)
    this.mesh.name = 'water'
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = false
  }

  update(x: number, z: number) {
    const s = U.uFogEnd.value * 2.1
    this.mesh.scale.set(s, 1, s)
    this.mesh.position.set(x, 0, z)
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
