<p align="center">
  <img src="public/favicon.svg" width="96" alt="">
</p>

<h1 align="center">Farworld</h1>

<p align="center">
  An endless 3D driving game that runs in the browser.<br>
  Swap cars mid-corner, change the weather as you go, and follow a road that never ends.
</p>

<p align="center">
  <a href="https://farworld.netlify.app/"><strong>Play it at farworld.netlify.app</strong></a>
</p>

<p align="center">
  Inspired by <a href="https://slowroads.io">Slow Roads</a> by Anslo.
  Car models by <a href="https://sketchfab.com/ddiaz-design">Ddiaz Design</a> and <a href="https://sketchfab.com/3d_Bob">4d_Bob</a>.
</p>

![Driving past a lake in the countryside, with the speedometer, road sign and driving menu on screen](docs/hero.jpg)

There are no laps, timers or opponents. The road, the hills, the lakes and every tree are generated while you drive.

## Features

- **An endless road** with bends, hills, banking, stone walls, fences and guard rails. The landscape is built in a background thread as you go.
- **Five kinds of scenery** that blend into each other: countryside, autumn forest, mountains, grassland and desert. Drive there, or jump straight to one from the menu.
- **Japan, with its own endless road:** cherry blossom avenues, the lakes below Mount Fuji, bamboo forest, Kyoto's
  wooden streets, Tokyo's neon and the rice-paddy countryside. Pick spring, summer, autumn or winter and the trees,
  ground, petals and sounds change to match. Switching country or place fades across without restarting the drive.
- **South Korea, driving on the right:** Seoul's neon streets and apartment towers, the countryside's tin-roofed
  farmhouses and greenhouses, a cherry blossom road with forsythia and a hilltop tower, a hanok village of tiled roofs
  and stone walls, and steep mountain roads through red pines and maples. Shop and road signs are in Hangul.
- **Five cars, switched instantly.** The new car takes over at the same speed, in the same spot, mid-bend if you like.
- **Six kinds of weather:** sunny, cloudy, rainy, foggy, snowy and night. Each fades into the next over four seconds, along with the light, the road surface, the grip and the sound.
- **Three cameras:** chase, close and first person.
- **Autodrive and lane assist** for when you would rather watch the view.
- **Sound made in code:** engines, wind, rain, thunder and birdsong, with no audio files.
- **Adjustable graphics,** and a resolution that adapts to slower machines. Phones and tablets get on-screen pedals.

### Scenery

![Countryside, autumn forest, mountains, grassland, desert, and the first-person view](docs/scenery.jpg)

### Weather

![Sunny, cloudy, rainy, foggy, snowy and night](docs/weather.jpg)

## Inspired by Slow Roads

Farworld exists because of [Slow Roads](https://slowroads.io), the endless driving game by Anslo
(Topograph Interactive). Its idea of a quiet, generated road with nothing to win and nowhere to be is what this project
set out to learn from. If you enjoy Farworld, play the original: it is free in the browser, and there is a bigger version
[on Steam](https://store.steampowered.com/app/3431300/).

Farworld is an independent project. It shares no code or assets with Slow Roads, and is not affiliated with or endorsed
by its creator.

## Car model credits

Thank you to the artists who shared these models on Sketchfab.

| Car in the game | Original model | Artist | Licence |
|---|---|---|---|
| Cyberpunk | [Cyberpunk car](https://sketchfab.com/3d-models/cyberpunk-car-b4301ff99d214d16a7a43708a5866bf0) | [4d_Bob](https://sketchfab.com/3d_Bob) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Vantage GTE | [2020 Aston Martin Vantage GTE](https://sketchfab.com/3d-models/2020-aston-martin-vantage-gte-76701626966347b5ac768fafe7d2602b) | [Ddiaz Design](https://sketchfab.com/ddiaz-design) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| Exige Cup 380 | [2017 Lotus Exige Cup 380](https://sketchfab.com/3d-models/2017-lotus-exige-cup-380-c8229ccea0594fa581cc4d18de3493d8) | [Ddiaz Design](https://sketchfab.com/ddiaz-design) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| EVO37 | [2022 Kimera EVO37](https://sketchfab.com/3d-models/2022-kimera-evo37-d3abf6a409c64c548046f1bf239a36a8) | [Ddiaz Design](https://sketchfab.com/ddiaz-design) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| TS 900 Racer | [2022 Tushek TS 900 Racer Pro](https://sketchfab.com/3d-models/2022-tushek-ts-900-racer-pro-064f555d611a471e86159476571f9d3c) | [Ddiaz Design](https://sketchfab.com/ddiaz-design) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |

**Changes made:** all five were resized and compressed, their materials were adjusted, and their wheels were set up to spin
and steer. The Vantage GTE and EVO37 were also simplified.

**The four CC BY-NC-SA cars are for non-commercial use only,** and the converted files in `public/assets/models` keep the
same licence as their originals. Remove those four before using this project in anything that earns money.

Car names, brands and sponsor logos belong to their owners. This project is not affiliated with any of them.

## Controls

| Key | Does |
|---|---|
| <kbd>W</kbd> <kbd>↑</kbd> | Accelerate |
| <kbd>S</kbd> <kbd>↓</kbd> | Brake, then reverse |
| <kbd>A</kbd> <kbd>D</kbd> <kbd>←</kbd> <kbd>→</kbd> | Steer |
| <kbd>Space</kbd> | Handbrake |
| <kbd>C</kbd> | Change camera |
| <kbd>1</kbd> to <kbd>5</kbd> | Switch car |
| <kbd>V</kbd> <kbd>B</kbd> | Car menu, weather menu |
| <kbd>F</kbd> | Autodrive. <kbd>W</kbd> raises its speed; braking or steering takes over |
| <kbd>R</kbd> | Back onto the road |
| <kbd>M</kbd> <kbd>H</kbd> | Mute, hide the display |
| <kbd>Esc</kbd> | Pause and settings |
| Drag | Look around |

## Run it locally

You need Node 20.19 or newer.

```bash
npm install
npm run dev
```

Then open the address it prints, usually http://localhost:5173.

| Command | Does |
|---|---|
| `npm run dev` | Starts the development server |
| `npm run build` | Checks types and writes the site to `dist/` |
| `npm run preview` | Serves the built site |

## Deploy

The build is a static site, so any static host works. On Netlify, set the build command to `npm run build` and the
publish directory to `dist`. If the address changes, update the `og:` links in `index.html` so link previews keep working.

## Built with

[React](https://react.dev), [Three.js](https://threejs.org) through [React Three Fiber](https://r3f.docs.pmnd.rs),
[Zustand](https://zustand.docs.pmnd.rs), TypeScript and [Vite](https://vite.dev). The physics, terrain, vegetation, sky,
weather and audio are written for this project.

## How it works

- **The road is a formula.** Its path, height and banking all follow from one seed, so the page and the background
  thread can each work out the same road without passing it back and forth.
- **The landscape is a formula too.** Ground height is a function of position. The terrain, the plants and the car's
  wheels all read from it, which is why the tyres stay on the ground.
- **Switching cars is a visibility flip.** Every car is loaded up front and parked under one node that the physics
  moves. Picking another car only changes which one is visible.
- **Weather is a list of numbers.** Each preset in `src/config/weather.ts` is a set of colours and amounts. Changing
  weather blends from whatever is on screen to the new list, and nothing in the world is rebuilt.

```
src/
  config/    cars, weather, scenery and quality presets: tune the game here
  core/      noise, shared shader code, texture loading
  store/     the player's choices, saved in the browser
  game/
    GameEngine.ts          runs every system in order, once a frame
    RoadPath.ts            the road as data
    RoadGenerator.ts       road surface, markings, walls, fences, signs
    TerrainField.ts        ground height and scenery at any position
    TerrainGenerator.ts    terrain tiles with levels of detail
    landscape.ts           builds ground, trees and grass inside terrain.worker.ts
    VehicleController.ts   driving physics
    VehicleManager.ts      the loaded cars and the instant switch
    ...                    camera, weather, lighting, sky, water, rain and snow, audio, input
  ui/        display, menus, settings, loading screen
scripts/
  prepare-cars.mjs         turns downloaded car models into game-ready ones
  bake_textures.py         generates every texture except the cars'
```

In development, open `/?test` to stop the clock and step the game by hand through `window.game` in the console.

## Add a car

1. Put its GLB in a `models/` folder (git ignores it) and add a line to `CARS` at the top of `scripts/prepare-cars.mjs`.
2. Install the conversion tools:
   ```bash
   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
   ```
3. Convert it:
   ```bash
   node scripts/prepare-cars.mjs models public/assets/models
   ```
4. Add its id and details, including the credit, to `src/config/cars.ts`. The menu, number key and credits page follow from there.

The script sets the real-world size, points the nose forward, separates the wheels so they can spin and steer, and
compresses the file.

## Other licences

- The typeface is [Overpass](https://overpassfont.org), under the SIL Open Font License.
- The Japanese shop and road signs are drawn with [Noto Sans CJK and Noto Serif CJK](https://github.com/notofonts/noto-cjk),
  under the SIL Open Font License, and so are the Korean ones. The shop names are ordinary words; the convenience
  stores and apartment numbers are made up.
- The landscape, textures, buildings, icon and sounds were made for this project.
- The code has no open-source licence yet, so please ask before reusing it.
