/**
 * A very small observable. State is mutated in place by `update` and every subscriber is told once
 * afterwards, which keeps large values (page images as base64) from being copied on every change.
 */
export interface Store<T> {
  get(): T;
  update(fn: (draft: T) => void): void;
  replace(next: T): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) l();
  };
  return {
    get: () => state,
    update(fn) {
      fn(state);
      notify();
    },
    replace(next) {
      state = next;
      notify();
    },
    subscribe(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}
