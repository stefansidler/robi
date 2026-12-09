/**
 * Makes the game element immune to the things a small child's hands trigger by accident: page
 * scrolling and rubber-banding, pinch and double-tap zoom, text selection, long-press menus.
 * Everything is undone by ListenerBag.dispose().
 */
import type { ListenerBag } from './listeners';
import { INPUT_TUNING } from './tuning';

const LOCKED_STYLES: ReadonlyArray<readonly [property: string, value: string]> = [
  ['touch-action', 'none'],
  ['user-select', 'none'],
  ['-webkit-user-select', 'none'],
  ['-webkit-touch-callout', 'none'],
  ['-webkit-tap-highlight-color', 'transparent'],
];

export function applyHygiene(
  target: HTMLElement,
  doc: Document,
  now: () => number,
  bag: ListenerBag,
): void {
  const style = target.style;
  for (const [property, value] of LOCKED_STYLES) {
    const previousValue = style.getPropertyValue(property);
    const previousPriority = style.getPropertyPriority(property);
    style.setProperty(property, value);
    bag.onDispose(() => {
      if (previousValue) style.setProperty(property, previousValue, previousPriority);
      else style.removeProperty(property);
    });
  }

  const block = (e: Event): void => e.preventDefault();
  bag.on(target, 'contextmenu', block);
  bag.on(target, 'dragstart', block);
  bag.on(target, 'selectstart', block);

  // iOS Safari pinch gestures (the events only exist in WebKit).
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    bag.on(doc, type, block, { passive: false });
  }

  // Non-passive on purpose: that is what lets preventDefault stop iOS scrolling and rubber-banding.
  bag.on(
    target,
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches.length > 1 && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  bag.on(
    target,
    'touchmove',
    (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    },
    { passive: false },
  );

  // Legacy double-tap zoom: a second tap right after the first one is cancelled.
  let lastTouchEnd = -Infinity;
  bag.on(
    target,
    'touchend',
    (e: TouchEvent) => {
      const t = now();
      if (t - lastTouchEnd < INPUT_TUNING.touch.doubleTapGuardMs && e.cancelable)
        e.preventDefault();
      lastTouchEnd = t;
    },
    { passive: false },
  );
}
