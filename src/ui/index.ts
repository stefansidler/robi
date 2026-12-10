import type { LevelDef } from '../levels/types';
import type { RobotKind, WorldSnapshot } from '../sim/types';
import { createPlaybook, paintbox, type Settings } from '../storage';
import { medal, playIsland, sceneCard, wordmark } from './art';
import { installHolds } from './holds';
import { esc, icon, starRow, type Icon } from './icons';
import { parentCorner } from './parent';

export type { Settings } from '../storage';
interface Callbacks {
  play(level: LevelDef, tint: string): void;
  leave(): void;
  beep(): void;
  gesture(): void;
  settings(value: Settings): void;
  pause(value: boolean): void;
}
type Screen = 'title' | 'robots' | 'levels' | 'playing' | 'complete' | 'error';

const names: Record<RobotKind, string[]> = {
  vacuum: ['Wohnzimmer', 'Küche', 'Kinderzimmer', 'Großes Haus', 'Familienhaus', 'Villa'],
  mower: [
    'Vorgarten',
    'Blumengarten',
    'Garten am Teich',
    'Spielplatz',
    'Apfelgarten',
    'Großer Park',
  ],
};
const nameOf = (level: LevelDef) => names[level.robot][level.number - 1] ?? level.id;
const holdRing =
  '<svg class="r-hold-ring" aria-hidden="true" viewBox="0 0 34 34"><circle cx="17" cy="17" r="15" pathLength="100"/></svg>';
const action = (act: string, label: string, html: string, cls: string, test = act) =>
  `<button type="button" class="${cls}" data-action="${esc(act)}" data-testid="${esc(test)}" aria-label="${esc(label)}">${html}</button>`;

function holdButton(compact = false) {
  return `<button type="button" data-hold="parent" data-testid="parent" class="r-hold ${compact ? 'r-round' : 'r-parent-link'}"
    data-hint="Zum Öffnen gedrückt halten" aria-description="Etwa eine Sekunde gedrückt halten. Auf der Tastatur die Leertaste oder Eingabetaste gedrückt halten."
    aria-label="Elternbereich öffnen" title="Zum Öffnen gedrückt halten">
    <span class="r-hold-symbol">${holdRing}${icon('lock')}</span>${compact ? '' : '<span>Für Erwachsene</span><small>Halten</small>'}</button>`;
}
/** The view button pictures the view it switches to. */
const viewButton = (thirdPerson: boolean) =>
  [
    icon(thirdPerson ? 'view-above' : 'view-behind'),
    thirdPerson ? 'Zur Draufsicht wechseln' : 'Zur Ansicht hinter dem Roboter wechseln',
  ] as const;
function masthead(back?: string, label = 'Zurück') {
  return `<header class="r-mast">${back ? action(back, label, icon('back'), 'r-round r-back') : ''}
    <div class="r-brand" aria-label="Robi Play Club"><span class="r-brand-stamp">${icon('badge')}</span><span>Robi <b>Play Club</b></span></div>
    ${holdButton()}</header>`;
}
const hills = `<div class="r-scenic-edge" aria-hidden="true"><svg viewBox="0 0 1440 150" preserveAspectRatio="none" focusable="false">
  <path d="M0 64C195 24 318 91 480 83 713 71 824 28 1016 49c156 18 305 31 424-6v107H0Z" fill="#e1ead5"/>
  <path d="M0 94c218-63 315 26 539 9 170-13 299-53 524-19 150 23 254 18 377-5v71H0Z" fill="#cfdfbd"/>
  <path d="M0 128c214-48 351 20 578 1 257-22 322-38 505-11 149 22 230 14 357-7" fill="none" stroke="#adc6a0" stroke-width="2" stroke-dasharray="6 10"/>
  </svg></div>`;

function heading(kicker: string, title: string, mark: Icon) {
  return `<header class="r-section-head"><p class="r-eyebrow">${icon(mark)} ${esc(kicker)}</p><h1 tabindex="-1">${esc(title)}</h1></header>`;
}

export function createUI(root: HTMLElement, levels: readonly LevelDef[], callbacks: Callbacks) {
  const book = createPlaybook();
  let screen: Screen = 'title';
  let kind: RobotKind = 'vacuum';
  let current: LevelDef | null = null;
  let liveWorld = false;
  let closeModal: (() => void) | null = null;
  let hudView: ((s: WorldSnapshot) => void) | null = null;
  let gestureSent = false;
  const sorted = (which: RobotKind) =>
    levels.filter((l) => l.robot === which).sort((a, b) => a.number - b.number);
  const find = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function gesture() {
    if (gestureSent) return;
    gestureSent = true;
    callbacks.gesture();
  }
  root.addEventListener(
    'pointerup',
    (e) => {
      if (e.isPrimary) gesture();
    },
    { capture: true },
  );
  root.addEventListener('click', gesture, { capture: true });
  root.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') gesture();
    },
    { capture: true },
  );
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  const cancelHold = installHolds(root, () => {
    if (!closeModal) openParent();
  });
  root.classList.add('r-ui');

  function paintScreen(next: Screen, html: string) {
    cancelHold();
    closeModal?.();
    hudView = null;
    const refocus = root.childElementCount > 0;
    screen = next;
    root.dataset.screen = next;
    root.innerHTML = html;
    if (refocus) root.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }
  function leave() {
    if (!liveWorld) return;
    liveWorld = false;
    callbacks.leave();
  }
  function openParent() {
    const pausing = liveWorld && screen === 'playing';
    if (pausing) callbacks.pause(true);
    closeModal = parentCorner(
      root,
      book.settings,
      (s) => {
        book.setSettings(s);
        callbacks.settings(book.settings);
      },
      () => {
        closeModal = null;
        if (pausing && liveWorld) callbacks.pause(false);
      },
      () => {
        leave();
        book.reset();
        callbacks.settings(book.settings);
        current = null;
        kind = 'vacuum';
        title();
      },
    );
  }
  function title() {
    paintScreen(
      'title',
      `<div class="r-page r-title-page">${hills}${masthead()}
      <main class="r-cover"><div class="r-cover-copy">
        <p class="r-eyebrow r-title-kicker"><span></span> Ein kleines Roboterabenteuer</p>
        <h1 tabindex="-1"><span class="r-sr">Robi</span>${wordmark()}</h1>
        <p class="r-tagline">Kleine Helfer. Große Abenteuer.</p>
        ${action('start', 'Spielen', `${icon('play')}<span>Spielen</span>`, 'r-primary r-start', 'title-start')}
      </div><div class="r-cover-art">${playIsland()}</div></main>
      <footer class="r-cover-foot"><span>${icon('touch')} Zum Fahren berühren</span><i></i><span>${icon('keys')} Pfeiltasten</span><i></i><span>${icon('pad')} Gamepad</span></footer>
    </div>`,
    );
  }
  function palette() {
    const colorNames: Record<string, string> = {
      Original: 'Original',
      Sky: 'Himmelblau',
      Leaf: 'Blattgrün',
      Peach: 'Pfirsich',
      Lilac: 'Flieder',
      Honey: 'Honiggelb',
    };
    return `<div class="r-paintbox" role="group" aria-label="Roboterfarben"><span class="r-paint-label">${icon('paint')}<span>Farben</span></span>
      ${[{ name: 'Original', color: null }, ...paintbox]
        .map(({ name, color }) => {
          const label = colorNames[name]!;
          return `<button type="button" class="r-swatch ${color ? '' : 'r-original'}" style="${color ? `--swatch:${color}` : ''}"
        aria-label="Farbe ${label}" title="Farbe ${label}" data-paint="${color ?? ''}" data-testid="tint-${name.toLowerCase()}" aria-pressed="${book.tint === color}">
        <i>${icon('check')}</i></button>`;
        })
        .join('')}</div>`;
  }
  function robotPicker() {
    const cards = (['vacuum', 'mower'] as const)
      .map(
        (type) =>
          `<button type="button" class="r-robot-card r-${type}" data-kind="${type}" aria-label="${type === 'vacuum' ? 'Saugroboter' : 'Mähroboter'} auswählen" data-testid="robot-${type}" style="--paint:${book.robotTint(type)}">
      <div class="r-robot-scene">${sceneCard(type, 1, true)}<span class="r-corner-stamp">${icon(type === 'vacuum' ? 'home' : 'leaf')}</span></div>
      <div class="r-robot-caption"><strong>${type === 'vacuum' ? 'Saugroboter' : 'Mähroboter'}</strong><span>${icon('arrow')}</span></div></button>`,
      )
      .join('');
    paintScreen(
      'robots',
      `<div class="r-page">${hills}${masthead('title', 'Zurück zum Start')}
      <main class="r-menu-body r-garage">${heading('Die Garage', 'Wähle deinen Helfer', 'badge')}
      <div class="r-robots">${cards}</div>${palette()}</main></div>`,
    );
  }
  function levelPicker() {
    const choices = sorted(kind);
    const cards = choices
      .map((level) => {
        const count = book.stars(level.id);
        return `<button type="button" class="r-level-card" data-level="${esc(level.id)}" data-testid="level-${esc(level.id)}"
        aria-label="Level ${level.number}: ${esc(nameOf(level))}" aria-description="${count} von ${level.sim.stars.length} Sternen gefunden">
        <div class="r-level-picture">${sceneCard(kind, level.number)}<img class="r-level-shot" alt="" draggable="false"></div>
        <div class="r-level-caption"><strong>${level.number}</strong><span class="r-stars" aria-hidden="true">${starRow(count, level.sim.stars.length)}</span></div></button>`;
      })
      .join('');
    paintScreen(
      'levels',
      `<div class="r-page">${hills}${masthead('robots', 'Zurück zur Roboterauswahl')}
      <main class="r-menu-body r-levels">${heading(kind === 'vacuum' ? 'Abenteuer drinnen' : 'Abenteuer draußen', kind === 'vacuum' ? 'Wähle ein Zimmer' : 'Wähle einen Garten', kind === 'vacuum' ? 'home' : 'leaf')}
      <div class="r-postcards">${cards}</div></main></div>`,
    );
    root.querySelectorAll<HTMLImageElement>('.r-level-shot').forEach((img, i) => {
      img.onload = () => img.classList.add('r-ready');
      img.onerror = () => img.remove();
      img.src = `./thumbs/${encodeURIComponent(choices[i].thumb || choices[i].id)}.png`;
    });
  }

  function start(level: LevelDef) {
    leave();
    current = level;
    kind = level.robot;
    const mowing = kind === 'mower';
    const goal = mowing ? 'Gemähtes Gras' : 'Gesammelte Krümel';
    const thirdPerson = book.settings.cameraView === 'third-person';
    const view = viewButton(thirdPerson);
    paintScreen(
      'playing',
      `<section class="r-hud" aria-label="Spielsteuerung">
      <div class="r-hud-left"><div class="r-chip r-battery" data-testid="battery" role="meter" aria-label="Akku" aria-valuemin="0" aria-valuemax="100">
        <span class="r-battery-sign">${icon('bolt')}</span><span class="r-cells">${'<i></i>'.repeat(5)}</span></div>
      <div class="r-chip r-progress" role="progressbar" aria-label="${goal}" aria-valuemin="0" aria-valuemax="100">
        ${icon(mowing ? 'grass' : 'cookie')}<span class="r-track"><i></i></span></div>
      <div class="r-chip r-star-chip" role="img"></div></div>
      <div class="r-hud-nav">${holdButton(true)}${action('levels', 'Zurück zur Levelauswahl', icon('back'), 'r-round r-exit', 'exit')}</div>
      <div class="r-hud-bottom"><button type="button" class="r-round r-camera" data-action="camera" data-testid="camera"
        aria-label="${thirdPerson ? 'Ansicht hinter dem Roboter' : 'Draufsicht'}" aria-pressed="${thirdPerson}" title="${view[1]}">${view[0]}</button>
        ${action('beep', 'Hupen', icon('beep'), 'r-beep')}</div>
      <div class="r-tip" data-testid="battery-tutorial" hidden role="status" aria-label="Akku fast leer. Fahre zur Ladestation.">${icon('battery')}${icon('arrow')}${icon('plug')}</div>
      <div class="r-phase" hidden role="status"></div>
      <div class="r-loading" role="status" aria-label="Level wird geladen"><span>${icon('badge')}</span></div>
    </section>`,
    );
    const battery = find('.r-battery'),
      sign = find('.r-battery-sign');
    const cells = [...root.querySelectorAll<HTMLElement>('.r-cells i')];
    const progress = find('.r-progress'),
      fill = find('.r-track i');
    const stars = find('.r-star-chip'),
      tip = find('.r-tip'),
      phaseEl = find('.r-phase');
    const loading = find('.r-loading');
    let bKey = '',
      bPercent = -1,
      pKey = '',
      starsKey = '',
      phaseKey = '';
    let until = -Infinity,
      first = true;
    hudView = (s) => {
      if (first) {
        loading.remove();
        first = false;
      }
      const b = s.battery,
        p = s.progress;
      const off = b.mode === 'off';
      const charging = b.charging || s.phase === 'charging';
      const stateKey = `${b.segments}:${b.state}:${off}:${charging}`;
      if (bKey !== stateKey) {
        bKey = stateKey;
        battery.hidden = off;
        battery.dataset.state = b.state;
        battery.dataset.segments = String(b.segments);
        battery.dataset.charging = String(charging);
        sign.innerHTML = icon(
          charging ? 'plug' : b.state === 'empty' ? 'moon' : b.state === 'good' ? 'bolt' : 'plug',
        );
        cells.forEach((cell, i) => cell.classList.toggle('r-lit', i < b.segments));
      }
      const pct = Math.round(b.level * 100);
      if (bPercent !== pct) {
        bPercent = pct;
        battery.setAttribute('aria-valuenow', String(pct));
        battery.setAttribute('aria-valuetext', `${pct}%`);
      }
      if (
        !off &&
        !book.plugSeen &&
        (b.state === 'low' || b.state === 'veryLow') &&
        !charging &&
        s.phase === 'driving'
      ) {
        until = s.time + 5;
        book.markPlugSeen();
      }
      if (off || b.state === 'good' || s.phase !== 'driving') until = -Infinity;
      const showingTip = s.time < until;
      if (tip.hidden === showingTip) tip.hidden = !showingTip;
      const percent = p.objectiveDone
        ? 100
        : Math.min(
            100,
            Math.round((mowing ? p.coverage : p.collected / Math.max(1, p.total)) * 100),
          );
      const progKey = `${percent}:${p.collected}:${p.total}`;
      if (pKey !== progKey) {
        pKey = progKey;
        progress.setAttribute('aria-valuenow', String(percent));
        progress.setAttribute(
          'aria-valuetext',
          mowing ? `${percent}% gemäht` : `${p.collected} von ${p.total} gesammelt`,
        );
        fill.style.transform = `scaleX(${percent / 100})`;
      }
      const sk = `${p.stars}:${p.starsTotal}`;
      if (starsKey !== sk) {
        starsKey = sk;
        book.recordStars(level.id, p.stars);
        stars.innerHTML = starRow(p.stars, p.starsTotal);
        stars.hidden = p.starsTotal === 0;
        stars.setAttribute('aria-label', `${p.stars} von ${p.starsTotal} Sternen`);
      }
      const phase =
        s.phase === 'rescue'
          ? s.rescueStage === 'asleep'
            ? 'asleep'
            : 'home'
          : s.phase === 'goHome'
            ? 'home'
            : s.phase === 'charging'
              ? 'charge'
              : '';
      if (phaseKey !== phase) {
        phaseKey = phase;
        phaseEl.hidden = !phase;
        phaseEl.innerHTML =
          phase === 'home'
            ? `${icon('arrow')}${icon('home')}<span class="r-sr">Zeit, nach Hause zu fahren</span>`
            : phase === 'charge'
              ? `${icon('bolt')}${icon('plug')}<span class="r-sr">Wird geladen</span>`
              : phase === 'asleep'
                ? `${icon('moon')}<span class="r-sr">Macht eine Pause</span>`
                : '';
      }
    };
    liveWorld = true;
    try {
      callbacks.play(level, book.robotTint(kind));
    } catch (e) {
      error(e instanceof Error ? e.message : 'The playground could not open.');
    }
  }

  function complete(s: WorldSnapshot) {
    if (!current || screen !== 'playing') return;
    book.recordStars(current.id, s.progress.stars);
    const bits = Array.from(
      { length: 26 },
      (_, i) =>
        `<i style="--x:${(i * 37 + 3) % 100}%;--y:${(i * 19 + 5) % 78}%;--a:${i * 41}deg;--delay:-${(i % 8) * 0.35}s;--conf:${['#dda56c', '#92ba91', '#df967e', '#9abfc2', '#c3add5'][i % 5]}"></i>`,
    ).join('');
    paintScreen(
      'complete',
      `<div class="r-page r-complete-page" data-testid="complete">${hills}
      ${masthead('levels', 'Zurück zur Levelauswahl')}<div class="r-confetti" aria-hidden="true">${bits}</div>
      <main class="r-finish" style="--paint:${book.robotTint(kind)}">${heading('Abenteuer geschafft', 'Gut gemacht!', 'flower')}
      <div class="r-medal">${medal(kind)}</div>
      <div class="r-awards" role="img" aria-label="${s.progress.stars} von ${s.progress.starsTotal} Sternen">${starRow(s.progress.stars, s.progress.starsTotal)}</div>
      <div class="r-finish-actions">${action('home', 'Startseite', icon('home'), 'r-secondary r-square')}
      ${action('replay', 'Level wiederholen', icon('replay'), 'r-secondary r-square')}
      ${action('next', 'Nächstes Level', `<span>Weiter</span>${icon('arrow')}`, 'r-primary')}</div></main></div>`,
    );
  }
  function error(message: string) {
    leave();
    paintScreen(
      'error',
      `<div class="r-page">${hills}${masthead()}
      <main class="r-error"><div class="r-error-mark">${icon('plug')}</div>
      <h1 tabindex="-1">Ein kleines Problem</h1><p role="alert">${esc(message)}</p>
      ${action('home', 'Startseite', `${icon('home')} Startseite`, 'r-primary')}</main></div>`,
    );
  }
  root.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('button') : null;
    if (!el || !root.contains(el) || closeModal) return;
    if (el.dataset.hold) {
      el.classList.add('r-hold-help');
      window.setTimeout(() => el.classList.remove('r-hold-help'), 1400);
      return;
    }
    if (el.hasAttribute('data-paint')) {
      book.setTint(el.dataset.paint || null);
      for (const swatch of root.querySelectorAll<HTMLElement>('[data-paint]'))
        swatch.setAttribute('aria-pressed', String((swatch.dataset.paint || null) === book.tint));
      for (const card of root.querySelectorAll<HTMLElement>('[data-kind]'))
        card.style.setProperty('--paint', book.robotTint(card.dataset.kind as RobotKind));
      return;
    }
    if (el.dataset.kind) {
      kind = el.dataset.kind as RobotKind;
      levelPicker();
      return;
    }
    if (el.dataset.level) {
      const level = levels.find((l) => l.id === el.dataset.level);
      if (level) start(level);
      return;
    }
    switch (el.dataset.action) {
      case 'start':
      case 'robots':
        leave();
        robotPicker();
        break;
      case 'home':
      case 'title':
        leave();
        title();
        break;
      case 'levels':
        leave();
        levelPicker();
        break;
      case 'camera': {
        const thirdPerson = book.settings.cameraView !== 'third-person';
        book.setSettings({
          ...book.settings,
          cameraView: thirdPerson ? 'third-person' : 'overhead',
        });
        callbacks.settings(book.settings);
        const [picture, hint] = viewButton(thirdPerson);
        el.setAttribute('aria-label', thirdPerson ? 'Ansicht hinter dem Roboter' : 'Draufsicht');
        el.setAttribute('aria-pressed', String(thirdPerson));
        el.title = hint;
        el.innerHTML = picture;
        break;
      }
      case 'beep':
        callbacks.beep();
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
          el.animate?.(
            [{ transform: 'scale(.93)' }, { transform: 'scale(1.045)' }, { transform: 'scale(1)' }],
            { duration: 200 },
          );
        }
        break;
      case 'replay':
        if (current) start(current);
        break;
      case 'next': {
        const order = [...sorted('vacuum'), ...sorted('mower')];
        if (current && order.length) start(order[(order.indexOf(current) + 1) % order.length]);
        break;
      }
    }
  });
  title();
  return {
    hud(s: WorldSnapshot) {
      hudView?.(s);
    },
    complete,
    error,
    get settings() {
      return book.settings;
    },
  };
}
