const HOLD_MS = 850;

// A hold moves focus (e.g. to the dialog's close button) while the key is still down.
// Don't let its final keyup or OS auto-repeat activate the newly focused control.
function finishKey(key: string) {
  const guard = new AbortController();
  const options = { capture: true, signal: guard.signal };
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== key) return;
      if (!e.repeat) {
        guard.abort();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    options,
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key !== key) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      guard.abort();
    },
    options,
  );
  window.addEventListener('blur', () => guard.abort(), { signal: guard.signal });
  document.addEventListener('visibilitychange', () => guard.abort(), options);
}

/** Deliberate, cancellable activation. Holding Space or Enter works just like a finger. */
export function installHolds(root: HTMLElement, activate: (el: HTMLButtonElement) => void) {
  let stop: (() => void) | null = null;
  root.style.setProperty('--hold-duration', `${HOLD_MS}ms`);

  const target = (event: Event) =>
    event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>('button[data-hold]')
      : null;

  function start(button: HTMLButtonElement, pointer?: number, key?: string) {
    if (stop) return;
    const listeners = new AbortController();
    const opt = { signal: listeners.signal };
    const cancel = () => {
      listeners.abort();
      clearTimeout(timer);
      button.classList.remove('r-holding');
      stop = null;
    };
    const timer = window.setTimeout(() => {
      cancel();
      if (button.isConnected) {
        if (key !== undefined) finishKey(key);
        activate(button);
      }
    }, HOLD_MS);
    stop = cancel;
    button.classList.add('r-holding');
    window.addEventListener('blur', cancel, opt);
    document.addEventListener('visibilitychange', cancel, opt);
    if (pointer !== undefined) {
      button.setPointerCapture(pointer);
      button.addEventListener('lostpointercapture', cancel, opt);
      button.addEventListener('pointercancel', cancel, opt);
      button.addEventListener(
        'pointerup',
        (e) => {
          if (e.pointerId === pointer) cancel();
        },
        opt,
      );
      button.addEventListener(
        'pointermove',
        (e) => {
          if (e.pointerId !== pointer) return;
          const r = button.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientY < r.top ||
            e.clientX > r.right ||
            e.clientY > r.bottom
          )
            cancel();
        },
        opt,
      );
    } else {
      button.addEventListener('blur', cancel, opt);
      button.addEventListener(
        'keyup',
        (e) => {
          if (e.key === key) {
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
        },
        opt,
      );
    }
  }
  root.addEventListener('pointerdown', (e) => {
    const button = target(e);
    if (button && e.button === 0 && e.isPrimary) start(button, e.pointerId);
  });
  root.addEventListener('keydown', (e) => {
    const button = target(e);
    if (!button || (e.key !== ' ' && e.key !== 'Enter')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) start(button, undefined, e.key);
  });
  return () => stop?.();
}
