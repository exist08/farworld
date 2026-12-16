export const WEATHERS = ['sunny', 'cloudy', 'rainy', 'foggy', 'snowy', 'night'] as const
export type Weather = (typeof WEATHERS)[number]

export const WEATHER_LABEL: Record<Weather, string> = {
  sunny: 'Sunny',
  cloudy: 'Cloudy',
  rainy: 'Rainy',
  foggy: 'Foggy',
  snowy: 'Snowy',
  night: 'Night',
}

/** Every look is a flat bag of numbers and colours, so any preset can blend into any other. */
export interface WeatherLook {
  /** key light (sun or moon) */
  azimuth: number
  elevation: number
  sun: number
  sunPower: number
  hemiSky: number
  hemiGround: number
  hemiPower: number
  top: number
  fog: number
  /** glow around the sun inside the haze */
  glow: number
  glowPower: number
  density: number
  mist: number
  cloudCover: number
  cloudSoft: number
  cloudLight: number
  cloudDark: number
  cloudShade: number
  wet: number
  rain: number
  snow: number
  snowfall: number
  stars: number
  moon: number
  disc: number
  wind: number
  exposure: number
  env: number
  /** 0..1, how much the car's own lights are needed */
  lamps: number
}

export const LOOKS: Record<Weather, WeatherLook> = {
  sunny: {
    azimuth: 112, elevation: 36, sun: 0xfff0d8, sunPower: 4.6,
    hemiSky: 0xc9d9ec, hemiGround: 0x7d7a5a, hemiPower: 1.95,
    top: 0x2a6cc0, fog: 0xb7d3ec, glow: 0xffd9a0, glowPower: 0.5, density: 0.00017, mist: 0.25,
    cloudCover: 0.54, cloudSoft: 0.26, cloudLight: 0xffffff, cloudDark: 0xb9cbe0, cloudShade: 0.5,
    wet: 0, rain: 0, snow: 0, snowfall: 0, stars: 0, moon: 0, disc: 1, wind: 1, exposure: 1.0, env: 1, lamps: 0,
  },
  cloudy: {
    azimuth: 120, elevation: 48, sun: 0xe9edf2, sunPower: 1.25,
    hemiSky: 0xc3cfdb, hemiGround: 0x6c6c55, hemiPower: 2.3,
    top: 0x8796a6, fog: 0xb4bec7, glow: 0xdfe4ea, glowPower: 0.12, density: 0.00034, mist: 0.4,
    cloudCover: 0.86, cloudSoft: 0.5, cloudLight: 0xd3dae1, cloudDark: 0x7c8894, cloudShade: 0.15,
    wet: 0, rain: 0, snow: 0, snowfall: 0, stars: 0, moon: 0, disc: 0, wind: 1.4, exposure: 1.0, env: 0.9, lamps: 0,
  },
  rainy: {
    azimuth: 130, elevation: 55, sun: 0xc9d3de, sunPower: 0.6,
    hemiSky: 0x97a5b3, hemiGround: 0x4b4d42, hemiPower: 2.1,
    top: 0x4c5762, fog: 0x7e8a95, glow: 0xa8b4bf, glowPower: 0.05, density: 0.00085, mist: 0.6,
    cloudCover: 0.98, cloudSoft: 0.55, cloudLight: 0x8e9aa5, cloudDark: 0x404a54, cloudShade: 0,
    wet: 1, rain: 1, snow: 0, snowfall: 0, stars: 0, moon: 0, disc: 0, wind: 2, exposure: 1.35, env: 1.15, lamps: 0.55,
  },
  foggy: {
    azimuth: 25, elevation: 22, sun: 0xfff0dc, sunPower: 1.0,
    hemiSky: 0xd3d8dc, hemiGround: 0x8a8a80, hemiPower: 2.1,
    top: 0xb3bcc4, fog: 0xc3c9cd, glow: 0xffe9cf, glowPower: 0.3, density: 0.0072, mist: 0.55,
    cloudCover: 0.4, cloudSoft: 0.8, cloudLight: 0xd0d5d9, cloudDark: 0xb5bcc2, cloudShade: 0,
    wet: 0.25, rain: 0, snow: 0, snowfall: 0, stars: 0, moon: 0, disc: 0.25, wind: 0.35, exposure: 0.95, env: 0.8, lamps: 0.6,
  },
  snowy: {
    azimuth: 108, elevation: 24, sun: 0xf3f0ff, sunPower: 1.35,
    hemiSky: 0xc4d2e6, hemiGround: 0xa3adbb, hemiPower: 1.75,
    top: 0x8ea3bb, fog: 0xc6d2e0, glow: 0xffeedd, glowPower: 0.16, density: 0.0013, mist: 0.4,
    cloudCover: 0.8, cloudSoft: 0.6, cloudLight: 0xdde6f0, cloudDark: 0x98a8ba, cloudShade: 0.08,
    wet: 0, rain: 0, snow: 1, snowfall: 1, stars: 0, moon: 0, disc: 0.1, wind: 1.1, exposure: 0.84, env: 0.85, lamps: 0.25,
  },
  night: {
    azimuth: -38, elevation: 33, sun: 0x9db8ea, sunPower: 1.5,
    hemiSky: 0x3a5488, hemiGround: 0x1c2430, hemiPower: 1.15,
    top: 0x081228, fog: 0x1a2946, glow: 0x5f7fb8, glowPower: 0.14, density: 0.00032, mist: 0.6,
    cloudCover: 0.4, cloudSoft: 0.35, cloudLight: 0x33456a, cloudDark: 0x0c1322, cloudShade: 0.25,
    wet: 0, rain: 0, snow: 0, snowfall: 0, stars: 1, moon: 1, disc: 1, wind: 0.8, exposure: 1.55, env: 0.9, lamps: 1,
  },
}
