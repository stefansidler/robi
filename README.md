# Robi

A little 3D driving game for small hands. Pick a robot vacuum to collect crumbs indoors, or a robot lawnmower to cut paths through the grass. All twelve places are open from the start. There are no timers, enemies or game-over screens.

**Play online:** https://stefansidler.github.io/robi/

## Play

Use Node.js 24 and npm. The Blender models are included; Blender isn't needed to play.

```sh
npm ci
npm run dev
```

Open the address Vite prints. For a tablet on the same trusted Wi-Fi network, run `npm run dev:lan` and open the **Network** address on the tablet. For offline installation, use HTTPS rather than the plain HTTP LAN address.

Tap Play, choose a robot and color, then tap a level picture. **Hold a finger or mouse button on the floor** to steer toward that spot; lift to stop. Arrow keys or WASD also steer. Tap the horn, tap the robot, or press Space/Enter to beep. A connected gamepad's left stick and A button also work.

Tap the **view button next to the horn** to see the room or garden from just behind the robot; its picture always shows the view you will switch to. The camera keeps the same distance everywhere: walls, doorframes and trees between it and the robot turn see-through instead of pushing the camera up. At a charging station, the camera pulls back to show the robot in its dock from the front, then eases behind the robot as it drives out. Tap the button again for the overhead view. Switching keeps your progress, and the game remembers your choice on this device.

| Vacuum      | Mower           |
| ----------- | --------------- |
| Living room | Front lawn      |
| Kitchen     | Flower garden   |
| Kids' room  | Pond yard       |
| Big house   | Playground park |
| Family home | Apple orchard   |
| Mansion     | Big park        |

Family home and Mansion are houses with six or seven rooms joined by doorways. Apple orchard and Big park are large gardens split by hedges and paths, each with three charging stations.

Pick up crumbs or mow the lawn, then follow the home arrow into a charging station to finish. Mowing finishes with a sweep at 95% coverage, or 85% in the two biggest gardens. Each level has three **optional** stars; a replay never erases a better score.

### Batteries and grown-up controls

The five bars show the battery charge. Driving uses energy; sitting still does not. At 30% the robot gives a gentle warning and points the way to a station. Below 12% it slows down. Approach the station from the **open side** and it parks, charges, and backs out on its own. If the battery empties first, the robot naps and drives itself home. It keeps everything it has collected or mown.

The back arrow in the top corner returns to the level pictures with a single tap. Hold the grown-up lock to change volume, music, steering style or battery mode. A full charge lasts about **90 seconds** of full-speed driving in Normal, **150** in Relaxed or **45** in Frequent. Off removes the battery mechanic. The first room and first lawn start partially charged to introduce the station. Settings, paint and stars stay in this browser; no account, analytics, external fonts or network services are used.

For a first playtest, try steering away from the dock with one finger, turning around a piece of furniture, following a low-battery arrow and letting go while the robot charges. Try landscape and portrait. If docking interrupts the fun, switch to Relaxed or Off.

## Install or host

```sh
npm run build
npm run preview
```

Serve `dist/` at a site root or subdirectory (including the trailing slash) on any HTTPS static host. Do not double-click `index.html`: modules and service workers need an HTTP origin. On a tablet, open the deployed page and choose **Install app** or **Share → Add to Home Screen**. Let the first online visit finish caching; after that, even levels not yet played work offline. The offline pack is generated at build time and covers the page, scripts, artwork and every model. Browser storage eviction or clearing site data can remove it.

Every push to `master` runs the unit tests, builds the game and publishes `dist/` to GitHub Pages (`.github/workflows/pages.yml`). An open or installed copy keeps its previous version until all Robi windows are closed and the game is opened again.

## Develop

- `src/sim/`: deterministic 60 Hz simulation. `tuning.ts` controls robot radius, acceleration, turn rate, assists, warning levels, drive time and charging. It does not depend on the browser or Three.js.
- `src/levels/{vacuum,mower}/`: layouts and objectives. Add a `LevelSpec` to the appropriate list, run it through `buildLevel`, and include the result in that robot's exported levels. Give it a unique ID, bounds, at least one station with space in front of it, a `scene` (floors, walls, props and camera), and either collectibles or a mowable area. `batteryStart` is optional (0–1, default full). Coordinates are in the ground plane: +X is right, +Z is toward the camera. Collider shapes and dock poses come from the model manifest, not duplicate hand-drawn footprints.
- `src/render/`, `src/input/`, `src/audio/`, `src/ui/`: presentation. `src/core/game.ts` wires them to the sim, pauses on backgrounding, and releases a level's resources when leaving.
- `assets/blender/`: original Python model builders. Models face +Z in the game and use about one unit per vacuum diameter. See `assets/conventions.json` for named animated parts and budgets. No downloaded models, textures or audio recordings are needed; sound and music are synthesized.

```sh
npm run assets                  # Rebuild models and manifest using local Blender
npm run assets -- robot_vacuum  # Or rebuild just one asset
npm run assets:preview -- docks # Also render preview PNGs
npm run assets:check -- --strict
npx playwright install chromium # Once, for browser QA and thumbnail generation
npm run thumbs                  # Re-render menu images and app icons from the game models
npm run typecheck
npm test                        # Simulation, controls, levels and headless playthroughs
npm run build && npm run e2e     # Browser and offline checks on the production build
E2E_DEV=1 npm run e2e           # Includes development-only toy shelf and audio checks
```

Set `BLENDER_PATH` to the Blender executable if it isn't on `PATH` or in its standard macOS location. While running the dev server, open `/gallery.html` to orbit a model, inspect its footprint and park marker, or try its eyelids. `/gallery.html?sheet=1` shows the whole toy shelf. The gallery is not part of the production game.
