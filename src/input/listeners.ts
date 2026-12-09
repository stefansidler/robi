/** Tracks every listener and side effect of the input layer so dispose() can undo all of them. */
export interface ListenerBag {
  on<E extends Event>(
    target: EventTarget,
    type: string,
    handler: (event: E) => void,
    options?: AddEventListenerOptions,
  ): void;
  /** Runs `undo` on dispose, together with the listener removals. */
  onDispose(undo: () => void): void;
  /** Idempotent. */
  dispose(): void;
}

export function createListenerBag(): ListenerBag {
  const undoers: Array<() => void> = [];
  return {
    on(target, type, handler, options) {
      const listener = handler as EventListener;
      target.addEventListener(type, listener, options);
      undoers.push(() => target.removeEventListener(type, listener, options));
    },
    onDispose(undo) {
      undoers.push(undo);
    },
    dispose() {
      for (let undo = undoers.pop(); undo; undo = undoers.pop()) undo();
    },
  };
}
