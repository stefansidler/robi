import type { Settings } from '../storage';
import { icon } from './icons';

type FullDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?(): void };
type FullElement = HTMLElement & { webkitRequestFullscreen?(): void };
const batteries = [
  ['off', 'Off'],
  ['relaxed', 'Relaxed'],
  ['normal', 'Normal'],
  ['frequent', 'Frequent'],
] as const;
const styles = [
  ['follow', 'Follow finger', 'touch'],
  ['joystick', 'Joystick', 'stick'],
] as const;

export function parentCorner(
  root: HTMLElement,
  initial: Settings,
  change: (s: Settings) => void,
  onClose: () => void,
  reset: () => void,
) {
  const doc = root.ownerDocument as FullDoc;
  const host = doc.documentElement as FullElement;
  let settings = { ...initial };
  const dialog = doc.createElement('dialog');
  dialog.className = 'r-parent';
  dialog.setAttribute('aria-labelledby', 'r-parent-title');
  dialog.innerHTML = `<div class="r-dialog-main">
    <header class="r-dialog-head"><span class="r-eyebrow">${icon('lock')} Grown-ups only</span><h2 id="r-parent-title">Parent corner</h2>
      <button type="button" class="r-round r-dialog-x" aria-label="Close parent corner" data-testid="parent-close" data-close>${icon('x')}</button></header>
    <div class="r-parent-body">
      <section class="r-audio"><label for="r-volume" class="r-label">${icon('beep')} Volume</label>
      <div class="r-volume"><input id="r-volume" type="range" min="0" max="100" step="1" value="${Math.round(settings.volume * 100)}"><output for="r-volume"></output></div>
      <label class="r-music">${icon('music')} Music <input type="checkbox" role="switch" aria-label="Music" data-testid="music-toggle" ${settings.music ? 'checked' : ''}><i aria-hidden="true"></i></label></section>
      <fieldset><legend>${icon('battery')} Battery mode</legend><div class="r-segment">
      ${batteries.map(([value, name]) => `<label><input type="radio" name="batteryMode" value="${value}" data-testid="battery-mode-${value}" ${settings.batteryMode === value ? 'checked' : ''}><span>${name}</span></label>`).join('')}</div>
      <small>Only driving uses power. An empty robot always rolls home.</small></fieldset>
      <fieldset><legend>${icon('touch')} Touch steering</legend><div class="r-segment">
      ${styles.map(([value, name, mark]) => `<label><input type="radio" name="style" value="${value}" data-testid="style-${value}" ${settings.style === value ? 'checked' : ''}><span>${icon(mark)}${name}</span></label>`).join('')}</div></fieldset>
      <div class="r-parent-extras"><button type="button" class="r-secondary" data-full>${icon('full')}<span></span></button><button type="button" class="r-text-button" data-reset data-testid="reset-game">Reset game</button></div>
      <p class="r-full-note" role="status" hidden></p>
    </div>
  </div><div class="r-confirm" hidden>
    <span class="r-confirm-icon">${icon('replay')}</span><h2>Start fresh?</h2>
    <p>This clears your stars, robot color, and settings on this device.</p>
    <div><button type="button" class="r-secondary" data-keep>Keep my game</button><button type="button" class="r-primary" data-erase data-testid="reset-confirm">Erase saved game</button></div>
  </div>`;
  const find = <T extends HTMLElement>(sel: string) => dialog.querySelector<T>(sel)!;
  const main = find('.r-dialog-main'),
    confirm = find('.r-confirm');
  const range = find<HTMLInputElement>('#r-volume');
  const music = find<HTMLInputElement>('.r-music input');
  const closeButton = find<HTMLButtonElement>('[data-close]');
  const full = find<HTMLButtonElement>('[data-full]');
  const note = find('.r-full-note');
  const fullscreen = () => Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  const fullLabel = () => {
    full.querySelector('span')!.textContent = fullscreen() ? 'Exit fullscreen' : 'Fullscreen';
    full.setAttribute('aria-pressed', String(fullscreen()));
  };
  doc.addEventListener('fullscreenchange', fullLabel);
  doc.addEventListener('webkitfullscreenchange', fullLabel);
  fullLabel();
  full.onclick = async () => {
    try {
      if (fullscreen()) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else doc.webkitExitFullscreen?.();
      } else if (host.requestFullscreen) await host.requestFullscreen();
      else if (host.webkitRequestFullscreen) host.webkitRequestFullscreen();
      else throw new Error();
      note.hidden = true;
      fullLabel();
    } catch {
      note.textContent = 'Fullscreen isn’t available here. Try adding Robi to your Home Screen.';
      note.hidden = false;
    }
  };
  const volumeLabel = () => {
    find('output').textContent = `${range.value}%`;
    range.style.setProperty('--volume', `${range.value}%`);
  };
  volumeLabel();
  const set = (value: Partial<Settings>) => {
    settings = { ...settings, ...value };
    change(settings);
  };
  range.oninput = () => {
    volumeLabel();
    set({ volume: range.valueAsNumber / 100 });
  };
  music.onchange = () => set({ music: music.checked });
  dialog.onchange = (e) => {
    if (!(e.target instanceof HTMLInputElement) || e.target.type !== 'radio') return;
    if (e.target.name === 'batteryMode')
      set({ batteryMode: e.target.value as Settings['batteryMode'] });
    if (e.target.name === 'style') set({ style: e.target.value as Settings['style'] });
  };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    doc.removeEventListener('fullscreenchange', fullLabel);
    doc.removeEventListener('webkitfullscreenchange', fullLabel);
    if (dialog.open) dialog.close();
    dialog.remove();
    onClose();
  };
  closeButton.onclick = close;
  dialog.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  dialog.onclose = close;
  const resetButton = find<HTMLButtonElement>('[data-reset]'),
    keep = find<HTMLButtonElement>('[data-keep]');
  resetButton.onclick = () => {
    main.hidden = true;
    confirm.hidden = false;
    dialog.setAttribute('aria-label', 'Confirm reset');
    dialog.removeAttribute('aria-labelledby');
    keep.focus();
  };
  keep.onclick = () => {
    confirm.hidden = true;
    main.hidden = false;
    dialog.removeAttribute('aria-label');
    dialog.setAttribute('aria-labelledby', 'r-parent-title');
    resetButton.focus();
  };
  find('[data-erase]').onclick = () => {
    close();
    reset();
  };
  root.append(dialog);
  dialog.showModal();
  closeButton.focus({ preventScroll: true });
  return close;
}
