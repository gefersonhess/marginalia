import {
	arr,
	bool,
	checkValue,
	type EpochMs,
	int,
	obj,
	opt,
	type Schema,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { parse, stringify } from "yaml";
import type { Author, Comment, LogEntry, Place, Thread, Version } from "./contract.ts";
import { linksIn } from "./links.ts";
import { type DocumentText, documentText, oneLine, shortId, slugOf } from "./text.ts";
import type { Range } from "./words.ts";

/** A discussion as it leaves for a repository and comes back: every id short, answers nobody posted left out. */
export type Archive = {
	/** The document it was made from; an import makes another. */
	readonly document: string;
	readonly name: string;
	readonly versions: readonly (Version & { readonly markdown: string })[];
	readonly threads: readonly ArchivedThread[];
};

export type ArchivedThread = {
	readonly thread: string;
	/** The words the thread started on, in the version it started in. */
	readonly on: Range & { readonly version: number; readonly quote: string; readonly diagram: boolean };
	/** What happened in it, oldest first. */
	readonly log: readonly ArchivedEntry[];
};

export type ArchivedEntry = ArchivedComment | ArchivedEvent;

/** `level`: the thread's id, or that of the comment whose side thread it is in. */
export type ArchivedComment = { readonly type: "comment"; readonly id: string } & Pick<
	Comment,
	"level" | "replyTo" | "author" | "quote" | "question" | "body" | "version" | "at"
> & { readonly attached: string | null };

/** Without an author and a time when a level was resolved before Marginalia recorded them. */
export type ArchivedEvent = Pick<LogEntry, "type" | "level" | "summary" | "version"> &
	Partial<Pick<LogEntry, "author" | "at">> & { readonly id: string };

export type ArchiveFile = { readonly path: string; readonly content: string };

const TITLE_MAX = 80;
const AGENT = "Agent";
const INDEX = "README.md";
const DISCUSSION = "discussion.yaml";
const NEWEST = "document.md";
const GENERATED = "<!-- Marginalia writes this file again at every sync, so don't edit it. -->";
const THREAD_FILE = /^threads\/.*?([^-/]+)\.yaml$/;

export const threadIdOf = (path: string): string | undefined => path.match(THREAD_FILE)?.[1];

export const isGenerated = (content: string): boolean => content.startsWith(GENERATED);

const pathOfVersion = (version: number, latest: number) => (version === latest ? NEWEST : `versions/${version}.md`);

type Rows = {
	readonly threads: readonly Thread[];
	readonly places: readonly Place[];
	readonly comments: readonly Comment[];
	readonly log: readonly LogEntry[];
};

export function archiveFrom(
	{ document, name, versions }: Omit<Archive, "threads">,
	{ threads, places, comments, log }: Rows,
): Archive {
	const placed = Map.groupBy(places, ({ thread }) => thread);
	const said = Map.groupBy(comments, ({ thread }) => thread);
	const happened = Map.groupBy(log, ({ thread }) => thread);
	return {
		document: shortId(document),
		name,
		versions,
		threads: threads
			.map((row) => {
				const { version, start, end, quote, diagram } = placed.get(row.thread)![0]!;
				return {
					thread: shortId(row.thread),
					on: { version, start, end, quote: quote ?? "", diagram },
					log: logOf(row, said.get(row.thread) ?? [], happened.get(row.thread) ?? []),
				};
			})
			.sort((a, b) => a.on.version - b.on.version || a.on.start - b.on.start),
	};
}

function logOf(thread: Thread, comments: readonly Comment[], log: readonly LogEntry[]): readonly ArchivedEntry[] {
	const entries = [
		...comments.map((row) => ({ key: row.comment, entry: commentOf(row) })),
		...log.map((row) => ({
			key: row.entry,
			entry: {
				type: row.type,
				id: shortId(row.entry),
				level: shortId(row.level),
				author: row.author,
				at: row.at,
				summary: row.summary,
				...(row.version === undefined ? {} : { version: row.version }),
			},
		})),
		...unrecorded(thread, comments, log),
	];
	return entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ entry }) => entry);
}

/** The levels that were resolved before Marginalia recorded it, each right after its last comment from then. */
function unrecorded(thread: Thread, comments: readonly Comment[], log: readonly LogEntry[]) {
	const inside = Map.groupBy(comments, ({ level }) => level);
	const allIn = (level: string): readonly string[] =>
		(inside.get(level) ?? []).flatMap(({ comment }) => [comment, ...allIn(comment)]);
	const levels = [
		{ level: thread.thread, summary: thread.summary },
		...comments.map(({ comment, summary }) => ({ level: comment, summary })),
	];
	return levels.flatMap(({ level, summary }) => {
		const first = log.find((entry) => entry.level === level && (entry.type === "reopen" || isSummary(entry)));
		const isMissing = first === undefined ? summary !== null : first.type !== "resolve";
		if (!isMissing) return [];
		const before = allIn(level).filter((id) => first === undefined || id < first.entry);
		const id = `${shortId(level)}-resolved`;
		const text = first === undefined ? (summary?.text ?? "") : "";
		const entry = { type: "resolve", id, level: shortId(level), summary: text } as const;
		return [{ key: `${before.reduce((a, b) => (a > b ? a : b), level)}~`, entry }];
	});
}

function commentOf({ comment, thread: _, asked: __, summary: ___, ...row }: Comment): ArchivedComment {
	return {
		...row,
		type: "comment",
		id: shortId(comment),
		level: shortId(row.level),
		replyTo: row.replyTo && shortId(row.replyTo),
	};
}

const isSummary = ({ type }: Pick<LogEntry, "type">) => type === "resolve" || type === "summary";

/** What each resolved level says after all of `log`. */
export function summariesIn(log: readonly ArchivedEntry[]): ReadonlyMap<string, string> {
	const summaries = new Map<string, string>();
	for (const entry of log) {
		if (entry.type === "comment") continue;
		if (isSummary(entry)) summaries.set(entry.level, entry.summary);
		else if (entry.type === "reopen") summaries.delete(entry.level);
	}
	return summaries;
}

const isRemoved = ({ log }: ArchivedThread) => removalIn(log) !== undefined;

/** The version that removed the thread of `log`, unless someone put it back after. */
export function removalIn(log: readonly ArchivedEntry[]): number | undefined {
	const last = log.findLast(({ type }) => type === "remove" || type === "restore");
	return last?.type === "remove" ? last.version : undefined;
}

const isResolved = ({ thread, log }: ArchivedThread) => summariesIn(log).has(thread);

/** `beside`: the folders next to this one that hold other documents, by the document's id. */
export function filesOf(archive: Archive, beside: ReadonlyMap<string, string> = new Map()): readonly ArchiveFile[] {
	const { document, name, versions, threads } = archive;
	const latest = versions.at(-1)?.version ?? 0;
	return [
		{ path: INDEX, content: indexOf(archive, beside) },
		{
			path: DISCUSSION,
			content: yaml({
				document,
				title: name,
				versions: versions.map(({ version, author, note, at, isSmallFix }) => ({
					version,
					...signed(author, at),
					...(isSmallFix ? { small_fix: true } : {}),
					...(note === "" ? {} : { note }),
				})),
			}),
		},
		...versions.map(({ version, markdown }) => ({
			path: pathOfVersion(version, latest),
			content: `${markdown}\n`,
		})),
		...threads.map((thread) => ({ path: pathOf(thread), content: threadFile(thread) })),
	];
}

const pathOf = ({ thread, on: { quote, diagram } }: ArchivedThread) =>
	`threads/${slugOf(diagram ? "diagram" : quote, "thread")}-${thread}.yaml`;

const yaml = (value: object) => stringify(value, { lineWidth: 0 });
const signed = (author: Author, at: EpochMs) => ({
	author: nameOf(author),
	...(author.kind === "agent" ? { agent: true } : {}),
	timestamp: stamp(at),
});

function threadFile(thread: ArchivedThread): string {
	const { on, log } = thread;
	return yaml({
		thread: thread.thread,
		selected_text: on.quote,
		...(on.diagram ? { diagram: true } : {}),
		position: `${on.start}-${on.end}`,
		started_in: on.version,
		status: removalIn(log) !== undefined ? "removed" : isResolved(thread) ? "resolved" : "open",
		log: log.map((entry) => ({
			id: entry.id,
			type: entry.type,
			...(entry.level === thread.thread ? {} : { in: entry.level }),
			...(entry.type === "comment" ? saidIn(entry) : happenedIn(entry)),
		})),
	});
}

const saidIn = ({ author, at, replyTo, quote, question, version, attached, body }: ArchivedComment) => ({
	...(replyTo === null ? {} : { reply_to: replyTo }),
	...(quote === "" ? {} : { quote }),
	...signed(author, at),
	...(question === "" ? {} : { question }),
	...(version === undefined ? {} : { version }),
	...(attached === null ? {} : { canvas: attached }),
	text: body,
});

const happenedIn = ({ author, at, version, summary }: ArchivedEvent) => ({
	...(author === undefined || at === undefined ? {} : signed(author, at)),
	...(version === undefined ? {} : { version }),
	...(summary === "" ? {} : { summary }),
});

function indexOf({ document, name, versions, threads }: Archive, beside: ReadonlyMap<string, string>): string {
	const latest = versions.at(-1)?.version ?? 0;
	const removed = threads.filter(isRemoved);
	const inText = threads.filter((thread) => !isRemoved(thread));
	const [open, resolved] = [inText.filter((thread) => !isResolved(thread)), inText.filter(isResolved)];
	const row = (thread: ArchivedThread) => {
		const comments = thread.log.filter((entry) => entry.type === "comment");
		const people = [...new Set(comments.map(({ author }) => nameOf(author)))].join(", ");
		const summary = oneLine(summariesIn(thread.log).get(thread.thread) ?? "");
		const removedIn = removalIn(thread.log);
		const facts = [
			`\`${thread.thread}\``,
			counted(comments.length, "comment"),
			people,
			...(removedIn === undefined ? [] : [`added in version ${thread.on.version}, removed in version ${removedIn}`]),
		].join(" · ");
		return `- [${linkText(titleIn(thread))}](<${pathOf(thread)}>)\n  ${facts}${summary && `\n  **${summary}**`}`;
	};
	const list = (title: string, rows: readonly ArchivedThread[]) =>
		rows.length === 0 ? [] : [`## ${title}`, rows.map(row).join("\n")];
	const said = threads.flatMap(({ log }) => log.flatMap((entry) => (entry.type === "comment" ? [entry.body] : [])));
	const linked = new Map<string, string>();
	for (const link of [versions.at(-1)?.markdown ?? "", ...said].flatMap(linksIn)) {
		if (shortId(link.document) === document) continue;
		const folder = beside.get(link.document);
		const thread = link.thread === null ? "" : `, thread \`${shortId(link.thread)}\``;
		const words = linkText(link.words);
		const where =
			folder === undefined ? `${words} · \`${shortId(link.document)}\`` : `[${words}](<../${folder}/${INDEX}>)`;
		linked.set(`${link.document}/${link.thread}`, `- ${where}${thread}`);
	}
	return paragraphs(
		GENERATED,
		`# ${oneLine(name)}`,
		`Version ${latest} · ${open.length} open, ${resolved.length} resolved${removed.length === 0 ? "" : `, ${removed.length} removed`} · [Current text](${NEWEST})`,
		"A discussion from [Marginalia](https://github.com/gefersonhess/marginalia). Read the decisions first, and open a " +
			"thread's file for the reasons. An id such as `5d0e97a4c1b2` never changes, and is the same in every file.",
		...list("Decisions", resolved),
		...list("Open questions", open),
		...list("Removed threads", removed),
		...(linked.size === 0 ? [] : ["## Linked documents", [...linked.values()].join("\n")]),
	);
}

export type Listed = {
	readonly folder: string;
	readonly name: string /** Unknown when a file is broken. */;
	readonly open: readonly string[] | undefined;
};

/** What the list of all discussions says of one, from its `files`. */
export function listed(folder: string, files: readonly ArchiveFile[]): Listed {
	const { name, threads } = archiveOf(files);
	return { folder, name, open: threads.filter((thread) => !isResolved(thread) && !isRemoved(thread)).map(titleIn) };
}

export function listOfAll(discussions: readonly Listed[]): string {
	return paragraphs(
		GENERATED,
		"# Discussions",
		"Each discussion's README lists its decisions and open questions.",
		discussions
			.map(({ folder, name, open }) =>
				[
					`- [${linkText(oneLine(name))}](<${folder}/${INDEX}>) · ${open === undefined ? "can't be read" : counted(open.length, "open question")}`,
					...(open ?? []).map((title) => `  - ${title}`),
				].join("\n"),
			)
			.join("\n"),
	);
}

const linkText = (text: string) => text.replace(/[[\]\\]/g, "\\$&");
const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;
const paragraphs = (...parts: readonly string[]) => `${parts.filter((part) => part !== "").join("\n\n")}\n`;
const cut = (text: string) => {
	const line = oneLine(text);
	return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX)}…` : line;
};
const titleIn = ({ on }: ArchivedThread) => (on.diagram ? "The diagram" : cut(on.quote));
export const nameOf = ({ kind, name }: Author) => (kind === "agent" ? AGENT : oneLine(name));
const stamp = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, "Z");

/** What is wrong with a file someone changed by hand. */
export class ArchiveError extends Error {
	constructor(path: string, problem: string) {
		super(`${path}: ${problem}`);
	}
}

const open = { open: true } as const;
const Signed = { author: opt(str()), agent: opt(bool()), timestamp: opt(str()) };
const DiscussionFile = obj(
	{
		document: str(),
		title: str({ min: 1 }),
		versions: arr(obj({ version: int({ min: 1 }), ...Signed, note: opt(str()), small_fix: opt(bool()) }, open)),
	},
	open,
);
const EntryFile = obj(
	{
		id: str({ min: 1, max: 80 }),
		type: str(),
		in: opt(str()),
		...Signed,
		reply_to: opt(str()),
		quote: opt(str()),
		question: opt(str()),
		version: opt(int({ min: 1 })),
		canvas: opt(str()),
		text: opt(str()),
		summary: opt(str()),
	},
	open,
);
const ThreadFile = obj(
	{
		thread: str({ min: 1, max: 80 }),
		selected_text: str(),
		diagram: opt(bool()),
		position: opt(str()),
		started_in: int({ min: 1 }),
		log: arr(EntryFile),
	},
	open,
);

export function archiveOf(files: readonly ArchiveFile[]): Archive {
	const contents = new Map(files.map(({ path, content }) => [path, content.replaceAll("\r\n", "\n")]));
	const read = (path: string) => {
		const content = contents.get(path);
		if (content === undefined) throw new ArchiveError(path, "is missing");
		return content;
	};
	const { document, title, versions: rows } = parsed(DISCUSSION, read(DISCUSSION), DiscussionFile);
	if (rows.length === 0) throw new ArchiveError(DISCUSSION, "has no versions");
	const versions = rows.map(({ version, note = "", small_fix: isSmallFix, ...by }, i) => {
		if (version !== i + 1) throw new ArchiveError(DISCUSSION, `its versions aren't 1 to ${rows.length} in order`);
		const { author, at } = signature(DISCUSSION, `version ${version}`, by);
		const markdown = read(pathOfVersion(version, rows.length)).replace(/\n$/, "");
		return { version, author, note, at, markdown, ...(isSmallFix && { isSmallFix }) };
	});
	const texts = versions.map(({ markdown }) => documentText(markdown));
	const threads = [...contents].flatMap(([path, content]) =>
		threadIdOf(path) === undefined ? [] : [threadOf(path, content, texts)],
	);
	const ids = threads.flatMap(({ thread, log }) => [thread, ...log.map(({ id }) => id)]);
	const twice = ids.find((id, i) => ids.indexOf(id) !== i);
	if (twice !== undefined) throw new ArchiveError("threads", `the id ${twice} is there twice`);
	return { document, name: title, versions, threads };
}

function threadOf(path: string, content: string, texts: readonly DocumentText[]): ArchivedThread {
	const file = parsed(path, content, ThreadFile);
	const { thread, selected_text: quote, started_in: version, diagram = false } = file;
	const text = texts[version - 1]?.text;
	if (text === undefined) throw new ArchiveError(path, `starts in version ${version}, which isn't there`);
	const range = placeOf(text, quote, Number.parseInt(file.position ?? "0", 10));
	if (range === undefined) throw new ArchiveError(path, `its words aren't in version ${version}: ${cut(quote)}`);

	const levels = new Map<string, string>([[thread, thread]]);
	const log = file.log.map((entry): ArchivedEntry => {
		const { id, type, in: level = thread, text: body = "", summary = "", reply_to: replyTo = null, ...row } = entry;
		if (!levels.has(level)) throw new ArchiveError(path, `${id} is in ${level}, which no comment before it has`);
		if (row.version !== undefined && row.version > texts.length)
			throw new ArchiveError(path, `${id} is on version ${row.version}, which isn't there`);
		const on = row.version === undefined ? {} : { version: row.version };
		if (type !== "comment") {
			if (!isEvent(type)) throw new ArchiveError(path, `${id} has an unknown type: ${type}`);
			if (type === "remove" && row.version === undefined)
				throw new ArchiveError(path, `${id} doesn't say which version removed the thread`);
			const isSigned = row.author !== undefined || row.timestamp !== undefined;
			return { type, id, level, summary, ...on, ...(isSigned ? signature(path, id, row) : {}) };
		}
		if (replyTo !== null && levels.get(replyTo) !== level)
			throw new ArchiveError(path, `${id} replies to ${replyTo}, which isn't before it on its level`);
		levels.set(id, level);
		const { quote: words = "", question = "", canvas: attached = null } = row;
		return {
			type,
			id,
			level,
			replyTo,
			...signature(path, id, row),
			quote: words,
			question,
			body,
			attached,
			...on,
		};
	});
	if (!log.some(({ type }) => type === "comment")) throw new ArchiveError(path, "has no comments");
	return { thread, on: { ...range, version, quote, diagram }, log };
}

const EVENTS: ReadonlySet<string> = new Set<LogEntry["type"]>(["resolve", "summary", "reopen", "remove", "restore"]);
const isEvent = (type: string): type is LogEntry["type"] => EVENTS.has(type);

function parsed<S extends Schema>(path: string, content: string, schema: S): Static<S> {
	let value: unknown;
	try {
		value = parse(content);
	} catch (error) {
		throw new ArchiveError(path, `isn't YAML: ${error instanceof Error ? error.message : error}`);
	}
	const problem = checkValue(schema, value);
	if (problem !== undefined) throw new ArchiveError(path, `doesn't fit the format at ${problem}`);
	return value as Static<S>;
}

type Signature = {
	readonly author?: string | undefined;
	readonly agent?: boolean | undefined;
	readonly timestamp?: string | undefined;
};

function signature(path: string, what: string, { author, agent, timestamp }: Signature) {
	const at = Date.parse(timestamp ?? "");
	if (Number.isNaN(at)) throw new ArchiveError(path, `${what} has no such time: ${timestamp ?? "none"}`);
	if (!agent && !author) throw new ArchiveError(path, `${what} has no author`);
	const by: Author = agent
		? { kind: "agent", name: "", imported: true }
		: { kind: "person", name: author!, imported: true };
	return { author: by, at: at as EpochMs };
}

/** The words of `quote`, the ones closest to `near`: a file's position is off once someone edits the text by hand. */
function placeOf(text: string, quote: string, near: number): Range | undefined {
	const words = quote.split(" ").map((word) => word.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&"));
	if (quote.trim() === "") return undefined;
	const found = Array.from(text.matchAll(new RegExp(words.join("\\s+"), "g")), ({ index, 0: all }) => ({
		start: index,
		end: index + all.length,
	}));
	return found.sort((a, b) => Math.abs(a.start - near) - Math.abs(b.start - near))[0];
}
