import type { Intent } from '../sim/types';
import type { ListenerBag } from './listeners';
import { keysToIntent, type DirectionKeys } from './mapping';
import type { InputContext } from './types';

// `event.code` is the physical key, so WASD keeps working on AZERTY/Dvorak layouts.
const DIRECTION_BY_CODE = new Map<string, keyof DirectionKeys>([
  ['ArrowUp', 'up'],
  ['KeyW', 'up'],
  ['ArrowDown', 'down'],
  ['KeyS', 'down'],
  ['ArrowLeft', 'left'],
  ['KeyA', 'left'],
  ['ArrowRight', 'right'],
  ['KeyD', 'right'],
]);

const BEEP_CODES: ReadonlySet<string> = new Set(['Space', 'Enter', 'NumpadEnter']);

/** Keys whose browser default (scrolling, "clicking" a focused button) must not run while steering. */
const SWALLOWED_CODES: ReadonlySet<string> = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  ...BEEP_CODES,
]);

export interface KeyboardSource {
  /** Writes the intent of the currently held keys. */
  read(out: Intent): Intent;
  /** Forgets every held key (blur, hidden tab, input disabled). */
  release(): void;
}

function hasShortcutModifier(e: KeyboardEvent): boolean {
  return e.ctrlKey || e.metaKey || e.altKey;
}

/** Typing in a form control must neither steer nor be swallowed. */
function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as Partial<HTMLElement> | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable === true
  );
}

export function attachKeyboard(win: Window, ctx: InputContext, bag: ListenerBag): KeyboardSource {
  const held = new Set<string>();
  const swallowed = new Set<string>();
  const keys: DirectionKeys = { up: false, down: false, left: false, right: false };

  const sync = (): void => {
    keys.up = held.has('ArrowUp') || held.has('KeyW');
    keys.down = held.has('ArrowDown') || held.has('KeyS');
    keys.left = held.has('ArrowLeft') || held.has('KeyA');
    keys.right = held.has('ArrowRight') || held.has('KeyD');
  };

  const release = (): void => {
    held.clear();
    swallowed.clear();
    sync();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    const shortcut = hasShortcutModifier(e);
    if (!shortcut && e.code !== 'Escape') ctx.gesture();
    if (shortcut) {
      // macOS does not deliver keyup events while Cmd is held, so nothing may stay pressed.
      if (e.metaKey) release();
      return;
    }
    if (!ctx.enabled || isEditableTarget(e.target)) return;

    const direction = DIRECTION_BY_CODE.get(e.code);
    const isBeep = BEEP_CODES.has(e.code);
    if (direction === undefined && !isBeep) return;
    if (isBeep && (e.target as HTMLElement | null)?.tagName === 'BUTTON') return;

    if (SWALLOWED_CODES.has(e.code)) {
      e.preventDefault();
      swallowed.add(e.code);
    }
    if (direction !== undefined) {
      held.add(e.code);
      sync();
    } else if (!e.repeat) {
      ctx.beep();
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    // Some browsers fire a focused button's click on keyup, so a swallowed keydown needs a swallowed keyup.
    if (swallowed.delete(e.code)) e.preventDefault();
    if (held.delete(e.code)) sync();
  };

  // Capture phase: runs before any element-level handler can stop the event.
  bag.on(win, 'keydown', onKeyDown, { capture: true });
  bag.on(win, 'keyup', onKeyUp, { capture: true });

  return { read: (out) => keysToIntent(keys, out), release };
}
