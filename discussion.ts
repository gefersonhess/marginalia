import type { Comment, Place, Summary, Thread, Version } from "./contract.ts";

/** A place that still has its words. */
type Found = Place & { readonly quote: string };

type Rows = {
	readonly versions: readonly Version[];
	readonly threads: readonly Thread[];
	readonly places: readonly Place[];
	readonly comments: readonly Comment[];
};

/** What the page asks about a document's threads. A level is a thread's id, or a comment's: the side thread under it. */
export class Discussion {
	readonly versions: readonly Version[];
	readonly latest: number;
	readonly #threads: ReadonlyMap<string, Thread>;
	readonly #comments: ReadonlyMap<string, Comment>;
	readonly #inside: ReadonlyMap<string, readonly Comment[]>;
	readonly #places: ReadonlyMap<string, readonly Place[]>;

	constructor({ versions, threads, places, comments }: Rows) {
		this.versions = versions;
		this.latest = versions.at(-1)?.version ?? 0;
		this.#threads = new Map(threads.map((thread) => [thread.thread, thread]));
		this.#comments = new Map(comments.map((comment) => [comment.comment, comment]));
		this.#inside = Map.groupBy(comments, ({ level }) => level);
		this.#places = Map.groupBy(places, ({ thread }) => thread);
	}

	comment(id: string): Comment | undefined {
		return this.#comments.get(id);
	}

	has(thread: string): boolean {
		return this.#threads.has(thread);
	}

	inside(level: string): readonly Comment[] {
		return this.#inside.get(level) ?? [];
	}

	/** Every comment in `level`, those of its side threads too. */
	count(level: string): number {
		return this.inside(level).reduce((sum, { comment }) => sum + 1 + this.count(comment), 0);
	}

	/** The comments in `level`, or deeper, that have a side thread. */
	sidesOf(level: string): readonly string[] {
		return this.inside(level).flatMap(({ comment }) =>
			this.inside(comment).length === 0 ? [] : [comment, ...this.sidesOf(comment)],
		);
	}

	openSidesOf(level: string): readonly string[] {
		return this.sidesOf(level).filter((id) => !this.isResolved(id));
	}

	/** From `level` up to its thread. */
	levels(level: string): readonly string[] {
		const above = this.comment(level)?.level;
		return above === undefined ? [level] : [level, ...this.levels(above)];
	}

	summary(level: string): Summary {
		return (this.#comments.get(level) ?? this.#threads.get(level))?.summary ?? null;
	}

	isResolved(level: string): boolean {
		return this.summary(level) !== null;
	}

	/** The threads of `version` in the order of its text. */
	threadsIn(version: number): readonly { readonly id: string; readonly place: Place }[] {
		return [...this.#threads.keys()]
			.flatMap((id) => {
				const place = this.place(id, version);
				return place === undefined || (this.removedIn(id) ?? version + 1) <= version ? [] : [{ id, place }];
			})
			.sort((a, b) => a.place.start - b.place.start);
	}

	removedIn(thread: string): number | undefined {
		return this.#threads.get(thread)?.removedIn;
	}

	/** The threads that `version` or one before it took out of the text. */
	removed(version: number): readonly { readonly id: string; readonly removedIn: number }[] {
		return [...this.#threads.values()].flatMap(({ thread: id, removedIn }) =>
			removedIn !== undefined && removedIn <= version ? [{ id, removedIn }] : [],
		);
	}

	place(thread: string, version: number): Place | undefined {
		return this.#placesOf(thread).find((place) => place.version === version);
	}

	startedIn(thread: string): number {
		return this.#placesOf(thread)[0]!.version;
	}

	/** The newest place up to `version` that still has the words. */
	lastSeen(thread: string, version: number): Found {
		return this.#seen(thread, version).at(-1)!;
	}

	/** The first version after `version` that no longer has the words. */
	changedAfter(thread: string, version: number): number | undefined {
		return this.#placesOf(thread).find((place) => place.version > version && place.quote === null)?.version;
	}

	/** What the words were before a small edit, and the version that made it. */
	edit(thread: string, version: number): { readonly version: number; readonly before: Found } | undefined {
		const seen = this.#seen(thread, version);
		const now = seen.at(-1);
		if (now === undefined || now.version !== version || now.quote === seen[0]!.quote) return undefined;
		const last = seen.findLastIndex(({ quote }) => quote !== now.quote);
		return { version: seen[last + 1]!.version, before: seen[last]! };
	}

	#placesOf(thread: string): readonly Place[] {
		return this.#places.get(thread) ?? [];
	}

	#seen(thread: string, version: number): readonly Found[] {
		return this.#placesOf(thread).filter((place): place is Found => place.version <= version && place.quote !== null);
	}
}
