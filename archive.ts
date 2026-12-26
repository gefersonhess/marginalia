import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { Author, Comment, Place, Summary, Thread, Version } from "./contract.ts";
import { type DocumentText, documentText, oneLine } from "./text.ts";
import type { Range } from "./words.ts";

/** A discussion as it leaves for a repository and comes back: every id short, answers nobody posted left out. */
export type Archive = {
	readonly name: string;
	readonly versions: readonly (Version & { readonly markdown: string })[];
	readonly threads: readonly ArchivedThread[];
};

export type ArchivedThread = {
	readonly thread: string;
	/** The words the thread started on, in the version it started in. */
	readonly on: Range & { readonly version: number; readonly quote: string; readonly diagram: boolean };
	/** The first version without those words. */
	readonly changedIn?: number | undefined;
	readonly summary: Summary;
	readonly comments: readonly ArchivedComment[];
};

/** `level`: the thread's id, or that of the comment whose side thread it is in. */
export type ArchivedComment = Omit<Comment, "thread" | "attached" | "asked"> & { readonly attached: string | null };

export type ArchiveFile = { readonly path: string; readonly content: string };

const FORMAT = 1;
const SLUG_MAX = 40;
const TITLE_MAX = 80;
const AGENT = "Agent";

const COMMENT = /^### (.+) · (\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC · `([^`]+)`$/;
const SIDE = /^## Side thread `([^`]+)` · (open|resolved)$/;
const POINTER = /^→ Side thread `/;
const DETAIL = /^↳ (\w+):? (.*)$/;
const SUMMARY = "**Summary:** ";
/** A line of a comment that would read as one of the file's own. */
const LOOKALIKE = /^\\*(?=### .+ · `|## Side thread `|→ Side thread `|↳ )/;
const THREAD_FILE = /^threads\/.*?([^-/]+)\.md$/;

/** An id's part that differs between any two ids. An id that came from a file ends in it too. */
export const shortId = (id: string): string => id.slice(id.lastIndexOf("-") + 1);

export const threadIdOf = (path: string): string | undefined => path.match(THREAD_FILE)?.[1];

export const isArchiveIndex = (content: string): boolean => fieldsOf(content).fields.marginalia !== undefined;

type Rows = {
	readonly threads: readonly Thread[];
	readonly places: readonly Place[];
	readonly comments: readonly Comment[];
};

export function archiveFrom(
	{ name, versions }: Omit<Archive, "threads">,
	{ threads, places, comments }: Rows,
): Archive {
	const placed = Map.groupBy(places, ({ thread }) => thread);
	const said = Map.groupBy(comments, ({ thread }) => thread);
	return {
		name,
		versions,
		threads: threads
			.map(({ thread, summary }) => {
				const [first, ...later] = placed.get(thread)!;
				const { version, start, end, quote, diagram } = first!;
				return {
					thread: shortId(thread),
					on: { version, start, end, quote: quote ?? "", diagram },
					changedIn: later.find((place) => place.quote === null)?.version,
					summary,
					comments: said.get(thread)!.map(({ thread: _, asked: __, ...row }) => ({
						...row,
						comment: shortId(row.comment),
						level: shortId(row.level),
						replyTo: row.replyTo && shortId(row.replyTo),
					})),
				};
			})
			.sort((a, b) => a.on.version - b.on.version || a.on.start - b.on.start),
	};
}

export function filesOf({ name, versions, threads }: Archive): readonly ArchiveFile[] {
	const latest = versions.at(-1)?.version ?? 0;
	return [
		{ path: "README.md", content: indexOf(name, latest, threads) },
		...versions.map(({ version, author, note, at, markdown }) => ({
			path: version === latest ? "document.md" : `versions/${version}.md`,
			content: `${header({ version, by: nameOf(author), date: stamp(at), note })}\n${markdown}\n`,
		})),
		...threads.map((thread) => ({ path: pathOf(thread), content: threadFile(thread) })),
	];
}

function pathOf({ thread, on: { quote, diagram } }: ArchivedThread): string {
	const words = (diagram ? "diagram" : quote).toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? ["thread"];
	let slug = words[0]!.slice(0, SLUG_MAX);
	for (const word of words.slice(1)) {
		if (slug.length + word.length >= SLUG_MAX) break;
		slug += `-${word}`;
	}
	return `threads/${slug}-${thread}.md`;
}

function indexOf(name: string, latest: number, threads: readonly ArchivedThread[]): string {
	const [open, resolved] = [threads.filter((t) => t.summary === null), threads.filter((t) => t.summary !== null)];
	const row = (thread: ArchivedThread) => {
		const { comments, changedIn, summary } = thread;
		const people = [...new Set(comments.map(({ author }) => nameOf(author)))].join(", ");
		const changed = changedIn === undefined ? "" : ` · text changed in version ${changedIn}`;
		const facts = `\`${thread.thread}\` · ${counted(comments.length)} · ${people}${changed}`;
		const text = summary?.text ? `\n  **${oneLine(summary.text)}**` : "";
		return `- [${titleOf(thread).replace(/[[\]\\]/g, "\\$&")}](<${pathOf(thread)}>)\n  ${facts}${text}`;
	};
	const list = (title: string, rows: readonly ArchivedThread[]) =>
		rows.length === 0 ? [] : [`## ${title}`, rows.map(row).join("\n")];
	return paragraphs(
		header({ marginalia: FORMAT, document: name }).trimEnd(),
		`# ${oneLine(name)}`,
		`Version ${latest} · ${open.length} open, ${resolved.length} resolved · [Current text](document.md)`,
		"A discussion exported from [Marginalia](https://github.com/gefersonhess/marginalia). Read a thread's summary " +
			"first, and its file for the reasons. An id such as `5d0e97a4c1b2` never changes, and is the same in every file.",
		...list("Open", open),
		...list("Resolved", resolved),
	);
}

function threadFile(thread: ArchivedThread): string {
	const { on, changedIn, summary, comments } = thread;
	const inside = Map.groupBy(comments, ({ level }) => level);
	const count = (level: string): number =>
		(inside.get(level) ?? []).reduce((sum, { comment }) => sum + 1 + count(comment), 0);
	const level = (id: string): readonly string[] => {
		const rows = inside.get(id) ?? [];
		return [
			...rows.map((row) => {
				const size = count(row.comment);
				return paragraphs(commentText(row), size > 0 ? pointer(row, size) : "").trimEnd();
			}),
			...rows.filter(({ comment }) => inside.has(comment)).flatMap(side),
		];
	};
	const side = (row: ArchivedComment): readonly string[] => [
		`## Side thread \`${row.comment}\` · ${statusOf(row.summary)}`,
		`Under ${nameOf(row.author)}'s comment “${cut(row.body)}”`,
		quoted(row.summary),
		...level(row.comment),
	];
	return paragraphs(
		header({
			thread: thread.thread,
			on: on.quote,
			...(on.diagram ? { diagram: true } : {}),
			started_in: on.version,
			position: `${on.start}-${on.end}`,
			...(changedIn === undefined ? {} : { changed_in: changedIn }),
			status: statusOf(summary),
		}).trimEnd(),
		`# On ${on.diagram ? "the diagram" : `“${titleOf(thread)}”`}`,
		quoted(summary),
		...level(thread.thread),
	);
}

function commentText({ comment, author, at, replyTo, quote, question, body, attached }: ArchivedComment): string {
	const by = question === "" ? nameOf(author) : `${AGENT}, posted by ${nameOf(author)}`;
	return paragraphs(
		`### ${by} · ${stamp(at)} · \`${comment}\``,
		replyTo === null ? "" : `↳ Reply to \`${replyTo}\``,
		quote === "" ? "" : `↳ On “${quote}”`,
		question === "" ? "" : `↳ Question: ${oneLine(question)}`,
		attached === null ? "" : `↳ Canvas \`${attached}\`, not saved here`,
		body.replaceAll("\r\n", "\n").split("\n").map(escaped).join("\n"),
	).trimEnd();
}

const pointer = ({ comment, summary }: ArchivedComment, size: number) => {
	const text = summary?.text ? `: ${oneLine(summary.text)}` : ".";
	return `→ Side thread \`${comment}\`, ${counted(size)}, ${statusOf(summary)}${text}`;
};

const quoted = (summary: Summary) => (summary?.text ? `> ${SUMMARY}${summary.text.replaceAll("\n", "\n> ")}` : "");
const statusOf = (summary: Summary) => (summary === null ? "open" : "resolved");
const counted = (count: number) => `${count} ${count === 1 ? "comment" : "comments"}`;
const paragraphs = (...parts: readonly string[]) => `${parts.filter((part) => part !== "").join("\n\n")}\n`;
const cut = (text: string) => {
	const line = oneLine(text);
	return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX)}…` : line;
};
const titleOf = ({ on }: ArchivedThread) => (on.diagram ? "The diagram" : cut(on.quote));
const nameOf = ({ kind, name }: Author) => (kind === "agent" ? AGENT : oneLine(name));
const authorOf = (name: string): Author =>
	name === AGENT ? { kind: "agent", name: "", imported: true } : { kind: "person", name, imported: true };
const stamp = (at: number) => `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const escaped = (line: string) => (LOOKALIKE.test(line) ? `\\${line}` : line);
const unescaped = (line: string) => (line.startsWith("\\") && LOOKALIKE.test(line) ? line.slice(1) : line);

type Fields = Readonly<Record<string, string | number | boolean>>;

/** A YAML header, its texts in JSON's quotes, which YAML reads the same. */
function header(fields: Fields): string {
	return `---\n${Object.entries(fields)
		.map(([key, value]) => `${key}: ${JSON.stringify(value)}\n`)
		.join("")}---\n`;
}

function fieldsOf(content: string): { readonly fields: Readonly<Record<string, string>>; readonly rest: string } {
	const [all, lines = ""] = content.match(/^---\n([\s\S]*?\n)---\n/) ?? [""];
	const fields = lines.split("\n").flatMap((line) => {
		const [, key, value] = line.match(/^(\w+): *(.*?) *$/) ?? [];
		return key === undefined || value === undefined ? [] : [[key, plain(value)] as const];
	});
	return { fields: Object.fromEntries(fields), rest: content.slice(all.length) };
}

function plain(value: string): string {
	if (!value.startsWith('"')) return value;
	try {
		return String(JSON.parse(value));
	} catch {
		return value;
	}
}

/** What is wrong with a file someone changed by hand. */
export class ArchiveError extends Error {
	constructor(path: string, problem: string) {
		super(`${path}: ${problem}`);
	}
}

export function archiveOf(files: readonly ArchiveFile[]): Archive {
	const contents = new Map(files.map(({ path, content }) => [path, content.replaceAll("\r\n", "\n")]));
	const read = (path: string) => {
		const content = contents.get(path);
		if (content === undefined) throw new ArchiveError(path, "is missing");
		return fieldsOf(content);
	};
	const { marginalia, document: name } = read("README.md").fields;
	if (marginalia !== String(FORMAT) || !name)
		throw new ArchiveError("README.md", `needs a header with \`marginalia: ${FORMAT}\` and \`document\``);

	const latest = numberIn(read("document.md").fields, "version", "document.md");
	const versions = Array.from({ length: latest }, (_, i) => {
		const path = i + 1 === latest ? "document.md" : `versions/${i + 1}.md`;
		const { fields, rest } = read(path);
		if (fields.version !== String(i + 1)) throw new ArchiveError(path, `isn't version ${i + 1}`);
		const [day, time] = (fields.date ?? "").split(" ");
		return {
			version: i + 1,
			author: authorOf(fields.by ?? AGENT),
			note: fields.note ?? "",
			at: timeOf(day, time, path),
			markdown: rest.replace(/^\n/, "").replace(/\n$/, ""),
		};
	});
	const texts = versions.map(({ markdown }) => documentText(markdown));
	const threads = [...contents].flatMap(([path, content]) =>
		threadIdOf(path) === undefined ? [] : [threadOf(path, content, texts)],
	);
	const ids = threads.flatMap(({ thread, comments }) => [thread, ...comments.map(({ comment }) => comment)]);
	const twice = ids.find((id, i) => ids.indexOf(id) !== i);
	if (twice !== undefined) throw new ArchiveError("threads", `the id ${twice} is there twice`);
	return { name, versions, threads };
}

function threadOf(path: string, content: string, texts: readonly DocumentText[]): ArchivedThread {
	const { fields, rest } = fieldsOf(content);
	const { thread, on: quote = "" } = fields;
	if (!thread) throw new ArchiveError(path, "needs a `thread` id in its header");
	const version = numberIn(fields, "started_in", path);
	const text = texts[version - 1]?.text;
	if (text === undefined) throw new ArchiveError(path, `starts in version ${version}, which isn't there`);
	const range = placeOf(text, quote, Number.parseInt(fields.position ?? "0", 10));
	if (range === undefined) throw new ArchiveError(path, `its words aren't in version ${version}: ${cut(quote)}`);

	const summaries = new Map<string, Summary>([[thread, fields.status === "resolved" ? NO_SUMMARY : null]]);
	const comments: { row: ArchivedComment; body: string[] }[] = [];
	let level = thread;
	let isInside = false;
	for (const line of rest.split("\n")) {
		const side = line.match(SIDE);
		if (side !== null) {
			level = side[1]!;
			isInside = false;
			summaries.set(level, side[2] === "resolved" ? NO_SUMMARY : null);
			continue;
		}
		const start = line.match(COMMENT);
		if (start !== null) {
			const [, by, day, time, comment] = start;
			const posted = by!.startsWith(`${AGENT}, posted by `) ? by!.slice(`${AGENT}, posted by `.length) : by!;
			const row = { comment: comment!, level, replyTo: null, author: authorOf(posted), quote: "", question: "" };
			comments.push({
				row: { ...row, body: "", attached: null, summary: null, at: timeOf(day, time, path) },
				body: [],
			});
			isInside = true;
			continue;
		}
		const last = comments.at(-1);
		if (!isInside || last === undefined) {
			const now = summaries.get(level);
			if (line.startsWith(">") && now) {
				const words = line.replace(/^> ?/, "");
				const said = now.text === "" ? words.replace(SUMMARY, "") : `${now.text}\n${words}`;
				summaries.set(level, { text: said, waiting: false });
			}
			continue;
		}
		if (POINTER.test(line)) continue;
		const detail = last.body.every((each) => each === "") ? line.match(DETAIL) : null;
		if (detail === null) last.body.push(unescaped(line));
		else last.row = { ...last.row, ...detailOf(detail[1]!, detail[2]!) };
	}
	const known = new Set([thread, ...comments.map(({ row }) => row.comment)]);
	for (const { row } of comments) {
		if (!known.has(row.level)) throw new ArchiveError(path, `the comment of side thread ${row.level} is missing`);
		if (row.replyTo !== null && !known.has(row.replyTo))
			throw new ArchiveError(path, `${row.comment} replies to ${row.replyTo}, which is missing`);
	}
	if (comments.length === 0) throw new ArchiveError(path, "has no comments");
	return {
		thread,
		on: { ...range, version, quote, diagram: fields.diagram === "true" },
		summary: summaries.get(thread) ?? null,
		comments: comments.map(({ row, body }) => ({
			...row,
			body: body.join("\n").trim(),
			summary: summaries.get(row.comment) ?? null,
		})),
	};
}

const NO_SUMMARY = { text: "", waiting: false } as const;

function detailOf(kind: string, text: string): Partial<ArchivedComment> {
	const code = text.match(/`([^`]+)`/)?.[1] ?? null;
	if (kind === "Reply") return { replyTo: code };
	if (kind === "On") return { quote: text.slice(1, -1) };
	if (kind === "Canvas") return { attached: code };
	if (kind === "Question") return { question: text };
	return {};
}

/** The words of `quote`, the ones closest to `near`: a header's position is off once someone edits the text by hand. */
function placeOf(text: string, quote: string, near: number): Range | undefined {
	const words = quote.split(" ").map((word) => word.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&"));
	if (quote.trim() === "") return undefined;
	const found = Array.from(text.matchAll(new RegExp(words.join("\\s+"), "g")), ({ index, 0: all }) => ({
		start: index,
		end: index + all.length,
	}));
	return found.sort((a, b) => Math.abs(a.start - near) - Math.abs(b.start - near))[0];
}

function numberIn(fields: Readonly<Record<string, string>>, key: string, path: string): number {
	const value = Number(fields[key]);
	if (!Number.isInteger(value) || value < 1) throw new ArchiveError(path, `needs \`${key}\` in its header`);
	return value;
}

function timeOf(day: string | undefined, time: string | undefined, path: string): EpochMs {
	const at = Date.parse(`${day}T${time}Z`);
	if (Number.isNaN(at)) throw new ArchiveError(path, `has no such date: ${day} ${time}`);
	return at as EpochMs;
}
