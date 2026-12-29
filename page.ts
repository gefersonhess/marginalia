import type { Context, Messages, Translator, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Access } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext } from "react";
import type { Answer, DocumentId, DocumentKind } from "./contract.ts";
import type { Discussion } from "./discussion.ts";
import type { messages } from "./messages.ts";
import type { DocumentText } from "./text.ts";
import type { Range } from "./words.ts";

/** Words of the document a new thread starts on. */
export type OnWords = Range & { readonly words: string };

/** A comment being written in a level. */
export type Writing = { readonly level: string; readonly replyTo?: string; readonly quote?: string };

/** A private question: about the document, words of it, or a level (`side`: the comment it may start a side thread under). */
export type Asking = { readonly answer?: string } & (
	| { readonly about: "document" }
	| { readonly about: "draft" }
	| { readonly about: "words"; readonly on: OnWords }
	| { readonly about: "level"; readonly level: string; readonly side?: string; readonly quote?: string }
);

export type View = {
	readonly version: number;
	readonly open: string | null;
	/** The side thread that the open thread shows instead of its main one, by the comment it is under. */
	readonly base: string | null;
	/** Shows the comments of a resolved thread, not only its summary. */
	readonly isUnfolded: boolean;
	/** Levels whose middle comments are shown too. */
	readonly wide: ReadonlySet<string>;
	readonly starting: OnWords | null;
	/** Words of the newest version that an Editor writes a pending fix for. */
	readonly fixing: Range | null;
	readonly writing: Writing | null;
	readonly asking: Asking | null;
	readonly summarizing: string | null;
	/** Lists every thread beside the text, instead of marks in the margin. */
	readonly isDiscussing: boolean;
	readonly isEditing: boolean;
};

/** With nothing being written or asked. */
export const CLOSED = { starting: null, fixing: null, writing: null, asking: null, summarizing: null } as const;

/** In the reader's draft. */
export const EDITING = { ...CLOSED, open: null, base: null, isEditing: true } as const;

export type Write = Access<typeof DocumentKind.contract, "write">;

type TextOf<T> = T extends Messages<infer N, infer M> ? Translator<N, M> : never;

export type Page = {
	readonly t: TextOf<typeof messages>;
	readonly workspace: WorkspaceId;
	readonly document: DocumentId;
	/** The document's name, once it is known. */
	readonly name: string;
	readonly doc: Discussion;
	readonly answers: readonly Answer[];
	readonly view: View;
	readonly read: Access<typeof DocumentKind.contract, "read"> | undefined;
	readonly comment: Access<typeof DocumentKind.contract, "comment"> | undefined;
	readonly consult: Access<typeof DocumentKind.contract, "consult"> | undefined;
	readonly write: Write | undefined;
	readonly mayDraw: boolean;
	readonly mayMake: boolean;
	/** The comments, answers and levels whose agent waits for an approval. */
	readonly waits: ReadonlySet<string>;
	readonly isPending: boolean;
	set(patch: Partial<View>): void;
	textOf(version: number): DocumentText | undefined;
	/** Runs a call on the server, then `then` when it was not refused. */
	run<T>(call: (ctx: Context) => Promise<T>, then?: (value: T) => void): Promise<void>;
	go(version: number): void;
	openThread(thread: string | null): void;
	/** Opens a thread of the newest version and brings it into view. */
	showThread(thread: string): void;
	/** Shows one level of the open thread: its main thread, or a side thread. */
	openLevel(level: string): void;
	resolve(level: string): void;
	/** A thread's words as people name it: quoted, or "the diagram". */
	wordsOf(thread: string): string;
	/** Who wrote a comment, as shown. */
	nameOf(comment: string): string;
};

export const PageContext = createContext<Page | null>(null);

export function usePage(): Page {
	const page = useContext(PageContext);
	if (page === null) throw new Error("marginalia: usePage outside a document's view");
	return page;
}
