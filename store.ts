import {
	arr,
	bool,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	inArray,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	type Tx,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { type Archive, ArchiveError, type ArchiveFile, archiveOf } from "./archive.ts";
import {
	Answer,
	Author,
	Comment,
	DocumentId,
	Files,
	LevelId,
	LogEntry,
	NewComment,
	NewThread,
	NewVersion,
	Place,
	Summary,
	Thread,
	Version,
	VersionNumber,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { marginaliaPlugin } from "./plugin.ts";
import { CommentsV1, VersionsV1 } from "./stored-v1.ts";
import { blockAt, type DocumentText, documentText, oneLine, trimmed } from "./text.ts";
import { Comparison, type Range } from "./words.ts";

const Id = str({ min: 1 });
const OfDocument = obj({ document: DocumentId });
const OfLevel = obj({ document: DocumentId, level: LevelId });
const BySummary = obj({ document: DocumentId, author: Author, level: LevelId, text: str() });
/** `person`: whose answer a comment may post. */
const By = { document: DocumentId, author: Author, person: opt(PersonId) };

/** Every document's discussion. It checks no caller: the kind's ticks admitted them. */
export const DiscussionStore = marginaliaPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		versions: queries(Version, { ofDocument: OfDocument }),
		threads: queries(Thread, { ofDocument: OfDocument }),
		places: queries(Place, { ofDocument: OfDocument }),
		comments: queries(Comment, { ofDocument: OfDocument }),
		log: queries(LogEntry, { ofDocument: OfDocument }),
		answers: queries(Answer, { ofPerson: obj({ document: DocumentId, person: PersonId }) }),
		create: method(obj({ document: DocumentId, markdown: str(), author: Author }), nul()),
		restore: method(obj({ document: DocumentId, files: Files }), nul()),
		save: method(obj({ document: DocumentId, author: Author, draft: NewVersion }), obj({ version: VersionNumber })),
		source: method(
			obj({ document: DocumentId, version: opt(VersionNumber) }),
			obj({ version: VersionNumber, markdown: str() }),
		),
		startThread: method(obj({ ...By, thread: NewThread }), obj({ thread: Id, comment: Id })),
		reply: method(obj({ ...By, comment: NewComment }), obj({ comment: Id })),
		resolve: method(BySummary, nul()),
		reopen: method(obj({ document: DocumentId, author: Author, level: LevelId }), nul()),
		setAsked: method(obj({ document: DocumentId, comment: Id, asked: bool() }), Comment),
		awaitSummary: method(OfLevel, nul()),
		stopAwaiting: method(OfLevel, nul()),
		fillSummary: method(BySummary, nul()),
		addQuestion: method(obj({ document: DocumentId, person: PersonId, question: str() }), obj({ answer: Id })),
		fillAnswer: method(obj({ document: DocumentId, answer: Id, body: str() }), nul()),
		discard: method(obj({ document: DocumentId, person: PersonId, answer: Id }), nul()),
		forget: method(obj({ persons: arr(PersonId) }), nul()),
		clear: method(OfDocument, nul()),
	},
});

const Versions = evolveTable(VersionsV1, (t) =>
	t.json("author", json(Author, { version: 2, migrate: (old) => old as Author })),
);

const Sources = marginaliaPlugin.table("sources", {
	version: 1,
	columns: { document: DocumentId, version: int(), markdown: str() },
	key: ["document", "version"],
});

const Threads = marginaliaPlugin.table("threads", {
	version: 1,
	columns: { document: DocumentId, thread: str(), summary: json(Summary, { version: 1 }) },
	key: ["document", "thread"],
});

const Places = marginaliaPlugin.table("places", {
	version: 1,
	columns: { document: DocumentId, thread: str(), version: int(), place: json(Place, { version: 1 }) },
	key: ["document", "thread", "version"],
});

const Comments = evolveTable(CommentsV1, (t) =>
	t.json("row", json(Comment, { version: 2, migrate: (old) => old as Comment })),
);

const Log = marginaliaPlugin.table("log", {
	version: 1,
	columns: { document: DocumentId, entry: str(), row: json(LogEntry, { version: 1 }) },
	key: ["document", "entry"],
});

const Answers = marginaliaPlugin.table("answers", {
	version: 1,
	columns: { document: DocumentId, answer: str(), person: PersonId, row: json(Answer, { version: 1 }) },
	key: ["document", "answer"],
	indexes: { by_person: ["document", "person", "answer"] },
});

type Said = Pick<Static<typeof NewComment>, "body" | "attached" | "answer">;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DiscussionStore, (_params, self) => {
		const versions = self.table(Versions);
		const sources = self.table(Sources);
		const threads = self.table(Threads);
		const places = self.table(Places);
		const comments = self.table(Comments);
		const log = self.table(Log);
		const answers = self.table(Answers);

		const placesOf = ({ document }: { readonly document: DocumentId }) =>
			query(Places)
				.where((r) => eq(r.document, document))
				.orderBy((r) => r.thread, "asc")
				.orderBy((r) => r.version, "asc");

		const latest = async (tx: Tx, document: DocumentId): Promise<number> => {
			const newest = query(Versions)
				.where((r) => eq(r.document, document))
				.orderBy((r) => r.version, "desc");
			return (await tx.page(versions, newest, 1)).items[0]?.version ?? 0;
		};

		const sourceOf = async (tx: Tx, document: DocumentId, version: number): Promise<string> => {
			const row = await tx.get(sources, { document, version });
			if (row === undefined) throw gone(`version ${version}`);
			return row.markdown;
		};

		const putVersion = (tx: Tx, document: DocumentId, version: number, markdown: string, by: Author, note = "") => {
			tx.put(versions, { document, version, author: by, note, at: epochNow() });
			tx.put(sources, { document, version, markdown });
		};

		const putPlace = (tx: Tx, document: DocumentId, place: Place) =>
			tx.put(places, { document, thread: place.thread, version: place.version, place });

		/** The levels from `level` up to its thread, itself first. */
		const chain = async (tx: Tx, document: DocumentId, level: string): Promise<readonly (Thread | Comment)[]> => {
			const thread = await tx.get(threads, { document, thread: level });
			if (thread !== undefined) return [{ thread: level, summary: thread.summary }];
			const comment = await tx.get(comments, { document, comment: level });
			if (comment === undefined) throw gone(level);
			return [comment.row, ...(await chain(tx, document, comment.row.level))];
		};

		const levelOf = async (tx: Tx, document: DocumentId, level: string) => (await chain(tx, document, level))[0]!;

		const setSummary = (tx: Tx, document: DocumentId, level: Thread | Comment, summary: Summary) => {
			if (!("comment" in level)) tx.update(threads, { document, thread: level.thread }, { summary });
			else tx.update(comments, { document, comment: level.comment }, { row: { ...level, summary } });
		};

		const record = (
			tx: Tx,
			document: DocumentId,
			{ thread, ...of }: Thread | Comment,
			what: Pick<LogEntry, "type" | "author" | "summary">,
		) => {
			const entry = uuidv7();
			const level = "comment" in of ? of.comment : thread;
			tx.put(log, { document, entry, row: { entry, thread, level, ...what, at: epochNow() } });
		};

		const reopened = (tx: Tx, document: DocumentId, level: Thread | Comment, author: Author) => {
			if (level.summary === null) return;
			setSummary(tx, document, level, null);
			record(tx, document, level, { type: "reopen", author, summary: "" });
		};

		/** What a comment says: its words, or the answer `person` posts, which leaves their answers. */
		const said = async (tx: Tx, document: DocumentId, person: PersonId | undefined, says: Said) => {
			const { body = "", attached = null, answer } = says;
			if (answer === undefined)
				return { question: "", body: attached === null ? words(body) : body.trim(), attached };
			const found = await tx.get(answers, { document, answer });
			if (found === undefined || found.person !== person || found.row.body === null) throw gone(`answer ${answer}`);
			tx.delete(answers, { document, answer });
			return { question: found.row.question, body: found.row.body, attached };
		};

		return {
			versions: self.queries(
				versions,
				{ map: ({ document: _, ...row }) => row },
				{
					// The key: the document fixed, then `version`.
					ofDocument: ({ document }) =>
						query(Versions)
							.where((r) => eq(r.document, document))
							.orderBy((r) => r.version, "asc"),
				},
			),
			threads: self.queries(
				threads,
				{ map: ({ document: _, ...row }) => row },
				{
					// The key: the document fixed, then `thread`, whose ids rise with time.
					ofDocument: ({ document }) =>
						query(Threads)
							.where((r) => eq(r.document, document))
							.orderBy((r) => r.thread, "asc"),
				},
			),
			// The key: the document fixed, then `thread` and `version`.
			places: self.queries(places, { map: ({ place }) => place }, { ofDocument: placesOf }),
			comments: self.queries(
				comments,
				{ map: ({ row }) => row },
				{
					// The key: the document fixed, then `comment`, whose ids rise with time.
					ofDocument: ({ document }) =>
						query(Comments)
							.where((r) => eq(r.document, document))
							.orderBy((r) => r.comment, "asc"),
				},
			),
			log: self.queries(
				log,
				{ map: ({ row }) => row },
				{
					// The key: the document fixed, then `entry`, whose ids rise with time.
					ofDocument: ({ document }) =>
						query(Log)
							.where((r) => eq(r.document, document))
							.orderBy((r) => r.entry, "asc"),
				},
			),
			answers: self.queries(
				answers,
				{ map: ({ row }) => row },
				{
					// Index `by_person`: the document and the person fixed, then `answer`.
					ofPerson: ({ document, person }) =>
						query(Answers)
							.where((r) => eq(r.document, document))
							.where((r) => eq(r.person, person))
							.orderBy((r) => r.answer, "asc"),
				},
			),

			create: ({ document, markdown, author }, ctx) =>
				self.tx(async (tx) => {
					if ((await latest(tx, document)) === 0) putVersion(tx, document, 1, markdown, author);
					return null;
				}, ctx),
			restore: ({ document, files }, ctx) =>
				self.tx(async (tx) => {
					if ((await latest(tx, document)) > 0) return null;
					const archive = read(files);
					const texts = new Map(archive.versions.map((row) => [row.version, documentText(row.markdown)]));
					const compare = comparisons(texts);
					for (const { markdown, ...row } of archive.versions) {
						tx.put(versions, { document, ...row });
						tx.put(sources, { document, version: row.version, markdown });
					}
					let count = 0;
					for (const { thread: name, on, summary, comments: rows } of archive.threads) {
						const thread = importedId(count++, name);
						const ids = new Map([[name, thread]]);
						for (const { comment } of rows) ids.set(comment, importedId(count++, comment));
						tx.put(threads, { document, thread, summary });
						const first = placeAt(texts.get(on.version)!, thread, on.version, on);
						for (const place of placesFrom(first, texts, compare)) putPlace(tx, document, place);
						for (const { attached, body, ...row } of rows) {
							const comment = ids.get(row.comment)!;
							const replyTo = row.replyTo && ids.get(row.replyTo)!;
							const text = attached === null ? body : `${body}\n\n${LOST_CANVAS}`.trim();
							const kept = { ...row, comment, thread, level: ids.get(row.level)!, replyTo, body: text };
							tx.put(comments, { document, comment, row: { ...kept, attached: null, asked: false } });
						}
					}
					return null;
				}, ctx),
			source: ({ document, version }, ctx) =>
				self.tx(async (tx) => {
					const number = version ?? (await latest(tx, document));
					return { version: number, markdown: await sourceOf(tx, document, number) };
				}, ctx),
			save: ({ document, author, draft: { base, markdown, note } }, ctx) =>
				self.tx(async (tx) => {
					const newest = await latest(tx, document);
					if (newest !== base) {
						throw invalid("args", `marginalia: version ${newest} is newer than ${base}; read it and try again`, {
							message: messages.message("newerVersion"),
						});
					}
					const version = newest + 1;
					putVersion(tx, document, version, markdown, author, note);
					const lastSeen = new Map<string, Place>();
					for await (const { place } of tx.rows(places, placesOf({ document })))
						if (place.quote !== null) lastSeen.set(place.thread, place);
					const text = documentText(markdown);
					const since = new Map<number, Comparison>();
					for (const last of lastSeen.values()) {
						if (!since.has(last.version)) {
							const before = documentText(await sourceOf(tx, document, last.version));
							since.set(last.version, new Comparison(before.text, text.text));
						}
						putPlace(tx, document, followed(last, since.get(last.version)!, version, text));
					}
					return { version };
				}, ctx),

			startThread: ({ document, author, person, thread: { version, start, end, ...says } }, ctx) =>
				self.tx(async (tx) => {
					const text = documentText(await sourceOf(tx, document, version));
					const range = trimmed(text.text, { start, end });
					if (range === undefined) {
						throw invalid("args", "marginalia: no words are selected", { message: messages.message("noWords") });
					}
					const thread = uuidv7();
					const texts = new Map([[version, text]]);
					const newest = await latest(tx, document);
					for (let next = version + 1; next <= newest; next++)
						texts.set(next, documentText(await sourceOf(tx, document, next)));
					const first = placeAt(text, thread, version, range);
					for (const place of placesFrom(first, texts, comparisons(texts))) putPlace(tx, document, place);
					tx.put(threads, { document, thread, summary: null });
					const comment = uuidv7();
					const row = {
						comment,
						thread,
						level: thread,
						replyTo: null,
						author,
						quote: "",
						summary: null,
						asked: false,
						version,
					};
					tx.put(comments, {
						document,
						comment,
						row: { ...row, ...(await said(tx, document, person, says)), at: epochNow() },
					});
					return { thread, comment };
				}, ctx),
			reply: ({ document, author, person, comment: { level, version, replyTo, quote, ...says } }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(versions, { document, version })) === undefined) throw gone(`version ${version}`);
					if (replyTo !== undefined) {
						const target = await tx.get(comments, { document, comment: replyTo });
						if (target === undefined) throw gone(replyTo);
						if (target.row.level !== level) {
							throw invalid("args", `marginalia: comment ${replyTo} is not in ${level}`, {
								message: messages.message("otherThread"),
							});
						}
					}
					const levels = await chain(tx, document, level);
					for (const each of levels) reopened(tx, document, each, author);
					const comment = uuidv7();
					const { thread } = levels[0]!;
					const row = {
						comment,
						thread,
						level,
						replyTo: replyTo ?? null,
						author,
						summary: null,
						asked: false,
						version,
					};
					tx.put(comments, {
						document,
						comment,
						row: {
							...row,
							quote: oneLine(quote ?? ""),
							...(await said(tx, document, person, says)),
							at: epochNow(),
						},
					});
					return { comment };
				}, ctx),

			resolve: ({ document, author, level, text }, ctx) =>
				self.tx(async (tx) => {
					const found = await levelOf(tx, document, level);
					const summary = text.trim();
					const isResolved = found.summary !== null;
					if (isResolved && summary === "") return null;
					setSummary(tx, document, found, { text: summary, waiting: false });
					record(tx, document, found, { type: isResolved ? "summary" : "resolve", author, summary });
					return null;
				}, ctx),
			reopen: ({ document, author, level }, ctx) =>
				self.tx(async (tx) => {
					reopened(tx, document, await levelOf(tx, document, level), author);
					return null;
				}, ctx),
			setAsked: ({ document, comment, asked }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(comments, { document, comment });
					if (found === undefined) throw gone(comment);
					const row = { ...found.row, asked };
					tx.update(comments, { document, comment }, { row });
					return row;
				}, ctx),
			awaitSummary: ({ document, level }, ctx) =>
				self.tx(async (tx) => {
					const found = await levelOf(tx, document, level);
					if (found.summary === null) throw notResolved(level);
					setSummary(tx, document, found, { ...found.summary, waiting: true });
					return null;
				}, ctx),
			stopAwaiting: ({ document, level }, ctx) =>
				self.tx(async (tx) => {
					const found = await levelOf(tx, document, level);
					if (found.summary !== null) setSummary(tx, document, found, { ...found.summary, waiting: false });
					return null;
				}, ctx),
			fillSummary: ({ document, author, level, text }, ctx) =>
				self.tx(async (tx) => {
					const found = await levelOf(tx, document, level);
					if (found.summary === null || !found.summary.waiting) throw notResolved(level);
					const summary = words(text);
					setSummary(tx, document, found, { text: summary, waiting: false });
					record(tx, document, found, { type: "summary", author, summary });
					return null;
				}, ctx),

			addQuestion: ({ document, person, question }, ctx) =>
				self.tx(async (tx) => {
					const answer = uuidv7();
					tx.put(answers, { document, answer, person, row: { answer, question: words(question), body: null } });
					return { answer };
				}, ctx),
			fillAnswer: ({ document, answer, body }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(answers, { document, answer });
					if (found === undefined || found.row.body !== null) throw gone(`question ${answer}`);
					tx.update(answers, { document, answer }, { row: { ...found.row, body: words(body) } });
					return null;
				}, ctx),
			discard: ({ document, person, answer }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(answers, { document, answer });
					if (found?.person === person) tx.delete(answers, { document, answer });
					return null;
				}, ctx),
			forget: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(answers, (r) => inArray(r.person, persons));
					return null;
				}, ctx),
			clear: ({ document }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(versions, (r) => eq(r.document, document));
					tx.deleteWhere(sources, (r) => eq(r.document, document));
					tx.deleteWhere(threads, (r) => eq(r.document, document));
					tx.deleteWhere(places, (r) => eq(r.document, document));
					tx.deleteWhere(comments, (r) => eq(r.document, document));
					tx.deleteWhere(log, (r) => eq(r.document, document));
					tx.deleteWhere(answers, (r) => eq(r.document, document));
					return null;
				}, ctx),
		};
	});
}

function placeAt(text: DocumentText, thread: string, version: number, range: Range): Place {
	return {
		thread,
		version,
		...range,
		quote: oneLine(text.text.slice(range.start, range.end)),
		diagram: blockAt(text, range.start)?.kind === "diagram",
	};
}

/**
 * Where `last`'s words are in `version`. `since` compares from the last version that still had them, so words that
 * come back are found again.
 */
function followed({ thread, start, end }: Place, since: Comparison, version: number, text: DocumentText): Place {
	const { range, found } = since.carry({ start, end });
	return found ? placeAt(text, thread, version, range) : { thread, version, ...range, quote: null, diagram: false };
}

function read(files: readonly ArchiveFile[]): Archive {
	try {
		return archiveOf(files);
	} catch (error) {
		if (error instanceof ArchiveError) throw invalid("args", `marginalia: ${error.message}`);
		throw error;
	}
}

type Texts = ReadonlyMap<number, DocumentText>;
type Compare = (from: number, to: number) => Comparison;

/** Compares two versions once, however many threads ask. */
function comparisons(texts: Texts): Compare {
	const made = new Map<string, Comparison>();
	return (from, to) => {
		const key = `${from}:${to}`;
		const comparison = made.get(key) ?? new Comparison(texts.get(from)!.text, texts.get(to)!.text);
		made.set(key, comparison);
		return comparison;
	};
}

/** Where a thread is from `first`, its start, through the newest version. */
function* placesFrom(first: Place, texts: Texts, compare: Compare): Generator<Place> {
	yield first;
	let last = first;
	for (let version = first.version + 1; texts.has(version); version++) {
		const place = followed(last, compare(last.version, version), version, texts.get(version)!);
		yield place;
		if (place.quote !== null) last = place;
	}
}

const LOST_CANVAS = "*A canvas was here. It wasn't saved with the discussion.*";

/** Ends in the id from the file, and sorts in the files' order before every id made here. */
const importedId = (index: number, id: string) => `${String(index).padStart(8, "0")}-${id}`;

function words(text: string): string {
	const body = text.trim();
	if (body === "") {
		throw invalid("args", "marginalia: the comment is empty", { message: messages.message("emptyComment") });
	}
	return body;
}

const gone = (what: string) =>
	invalid("args", `marginalia: ${what} is not in this document`, { message: messages.message("gone") });

const notResolved = (level: string) =>
	invalid("args", `marginalia: nobody waits for a summary of ${level} now`, { message: messages.message("gone") });
