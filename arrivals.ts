import { useSyncExternalStore } from "react";
import type { Target } from "./links.ts";

/** The thread a followed link leads to, until its document shows it: an app's address has no room for one. */
let awaited: Target | null = null;
const watchers = new Set<() => void>();

export function expect(target: Target | null): void {
	awaited = target;
	for (const changed of watchers) changed();
}

function watch(changed: () => void): () => void {
	watchers.add(changed);
	return () => watchers.delete(changed);
}

export function useAwaited(document: string): string | null {
	return useSyncExternalStore(watch, () => (awaited?.document === document ? awaited.thread : null));
}
