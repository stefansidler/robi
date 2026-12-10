# Robi

Ein kleines 3D-Fahrspiel für Kinderhände. Wähle einen Saugroboter, der drinnen Krümel einsammelt, oder einen Mähroboter, der draußen Bahnen durchs Gras fährt. Alle zwölf Orte sind von Anfang an offen. Es gibt keine Zeitlimits, Gegner oder Game-over-Bildschirme.

**Play online:** https://stefansidler.github.io/robi/

## Play

Verwende Node.js 24 und npm. Die Blender-Modelle sind enthalten; zum Spielen wird Blender nicht benötigt.

```sh
npm ci
npm run dev
```

Öffne die von Vite angezeigte Adresse. Für ein Tablet im selben vertrauenswürdigen WLAN führe `npm run dev:lan` aus und öffne auf dem Tablet die **Network**-Adresse. Für eine Offline-Installation brauchst du HTTPS statt der einfachen HTTP-Adresse im lokalen Netzwerk.

Tippe auf **Spielen**, wähle einen Roboter und seine Farbe und tippe dann auf ein Levelbild. **Halte einen Finger oder die Maustaste auf dem Boden gedrückt**, um den Roboter zu diesem Punkt zu lenken; lasse los, um anzuhalten. Du kannst auch mit den Pfeiltasten oder WASD steuern. Tippe auf die Hupe oder den Roboter oder drücke Leertaste/Eingabetaste, um zu hupen. Auch der linke Stick und die A-Taste eines verbundenen Gamepads funktionieren.

Tippe auf die **Ansichtstaste neben der Hupe**, um Zimmer oder Garten von hinter dem Roboter zu sehen. Das Symbol zeigt immer die Ansicht, zu der du wechselst. Die Kamera bleibt überall im gleichen Abstand: Wände, Türrahmen und Bäume zwischen Kamera und Roboter werden durchsichtig, statt die Kamera nach oben zu schieben. An der Ladestation zeigt die Kamera den Roboter von vorn in seiner Station und wechselt beim Herausfahren sanft hinter ihn. Tippe erneut auf die Taste für die Draufsicht. Dein Spielfortschritt bleibt beim Ansichtswechsel erhalten; das Spiel merkt sich deine Wahl auf diesem Gerät.

| Saugroboter  | Mähroboter      |
| ------------ | --------------- |
| Wohnzimmer   | Vorgarten       |
| Küche        | Blumengarten    |
| Kinderzimmer | Garten am Teich |
| Großes Haus  | Spielplatz      |
| Familienhaus | Apfelgarten     |
| Villa        | Großer Park     |

Familienhaus und Villa sind Häuser mit sechs oder sieben Zimmern, die durch Türöffnungen verbunden sind. Apfelgarten und Großer Park sind weitläufige Gärten mit Hecken und Wegen und jeweils drei Ladestationen.

Sammle Krümel oder mähe den Rasen und folge dann dem Pfeil nach Hause zu einer Ladestation, um das Level abzuschließen. Beim Mähen wird das Level bei 95 % Flächenabdeckung beendet, in den zwei größten Gärten schon bei 85 %. Jedes Level hat drei **optionale** Sterne; bei einem erneuten Versuch bleibt eine bessere Punktzahl erhalten. Kleine Spielsachen reagieren auf echte Physik: Bälle rollen davon, Bauklotz-Türme stürzen ein, und Autos, Teddys und Igel rutschen und kippen, wenn der Roboter gegen sie fährt.

### Batteries and grown-up controls

Die fünf Balken zeigen den Akkustand. Beim Fahren wird Energie verbraucht, im Stillstand nicht. Bei 30 % gibt der Roboter einen sanften Hinweis und zeigt den Weg zur Ladestation. Unter 12 % fährt er langsamer. Fahre von der **offenen Seite** an die Station heran: Der Roboter parkt, lädt auf und fährt anschließend selbstständig wieder heraus. Ist der Akku vorher leer, macht der Roboter ein Nickerchen und fährt dann von allein nach Hause. Alles Gesammelte und Gemähte bleibt erhalten.

Der Zurück-Pfeil in der oberen Ecke bringt dich mit einem Tippen zur Levelauswahl. Halte das Schloss für Erwachsene gedrückt, um Lautstärke, Musik, Steuerung oder Akkumodus zu ändern. Eine volle Ladung reicht für etwa **90 Sekunden** Fahrt mit voller Geschwindigkeit im normalen Modus, **150** im entspannten oder **45** im häufigen Modus. Bei „Aus“ gibt es keinen Akku. Im ersten Zimmer und auf dem ersten Rasen startet der Roboter mit teilweise geladenem Akku, damit du die Ladestation ausprobieren kannst. Einstellungen, Farbe und Sterne werden in diesem Browser gespeichert; es werden kein Konto, keine Analysedaten, externen Schriftarten oder Netzwerkdienste verwendet.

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
