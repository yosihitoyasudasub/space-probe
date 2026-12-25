// A minimal external store. The engine writes to it ~15 times per second, and only the components
// whose selected value really changed render again.

import { useSyncExternalStore } from 'react';

export interface Store<T extends object> {
    get(): T;
    set(patch: Partial<T>): void;
    subscribe(listener: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
    let state = initial;
    const listeners = new Set<() => void>();
    return {
        get: () => state,
        set: (patch) => {
            const changed = (Object.keys(patch) as (keyof T)[]).some((key) => !Object.is(patch[key], state[key]));
            if (!changed) return;
            state = { ...state, ...patch };
            listeners.forEach((listener) => listener());
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

/** @param select must return a primitive or a stable reference, never a new object */
export function useStore<T extends object, S>(store: Store<T>, select: (state: T) => S): S {
    const read = () => select(store.get());
    return useSyncExternalStore(store.subscribe, read, read);
}
