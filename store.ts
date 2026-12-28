import {
	and,
	arr,
	bool,
	EpochMs,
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
	union,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type Archive,
	ArchiveError,
	type ArchiveFile,
	archiveFrom,
	archiveOf,
	filesOf,
	nameOf,
	removalIn,
	summariesIn,
} from "./archive.ts";
import {
	Answer,
	Author,
	Comment,
	DocumentId,
	Draft,
	Files,
	Fix,
	LevelId,
	LogEntry,
	NewComment,
	NewFix,
	NewThread,
	NewVersion,
	Place,
	type Summary,
	Sync,
	SyncProblem,
	SyncTarget,
	Thread,
	Version,
	VersionNumber,
	Wait,
} from "./contract.ts";
import { placed } from "./fixes.ts";
import { linksIn } from "./links.ts";
import { messages } from "./messages.ts";
import { marginaliaPlugin } from "./plugin.ts";
import { AnswersV1, CommentsV1, LogV1, ThreadsV1, VersionsV1 } from "./stored-v1.ts";
import { blockAt, type DocumentText, documentText, oneLine, onlyPlace, trimmed } from "./text.ts";
import { Comparison, type Range } from "./words.ts";

const Id = str({ min: 1 });
const OfDocument = obj({ document: DocumentId });
type OfDocument = Static<typeof OfDocument>;
const OfPerson = obj({ document: DocumentId, person: PersonId });
const OfLevel = obj({ document: DocumentId, level: LevelId });
const BySummary = obj({ document: DocumentId, author: Author, level: LevelId, text: str() });
/** `person`: whose answer a comment may post. */
const By = { document: DocumentId, author: Author, person: opt(PersonId) };

const Hashes = arr(obj({ path: str(), hash: str() }));

/** Stands in `document`: in its newest text, or in a comment of `thread`. */
const StoredLink = obj({
	document: DocumentId,
	thread: union([Id, nul()]),
	before: str(),
	words: str(),
	after: str(),
});

/** Every document's discussion. It checks no caller: the kind's ticks admitted them. */
export const DiscussionStore = marginaliaPlugin.local("store", {
	version: 6,
	params: {},
	members: {
		versions: queries(Version, { ofDocument: OfDocument }),
		threads: queries(Thread, { ofDocument: OfDocument }),
		places: queries(Place, { ofDocument: OfDocument }),
		comments: queries(Comment, { ofDocument: OfDocument }),
		log: queries(LogEntry, { ofDocument: OfDocument }),
		answers: queries(Answer, { ofPerson: OfPerson }),
		waits: queries(Wait, { ofDocument: OfDocument }),
		linksTo: method(OfDocument, arr(StoredLink)),
		setWaiting: method(obj({ document: DocumentId, subject: Id, isWaiting: bool() }), nul()),
		syncs: queries(Sync, { ofDocument: OfDocument }),
		files: method(obj({ document: DocumentId, name: str() }), obj({ files: Files, changes: int() })),
		syncTo: method(obj({ document: DocumentId, workspace: WorkspaceId, target: union([SyncTarget, nul()]) }), nul()),
		/** The target with the files as the last sync wrote them. */
		syncOf: method(
			OfDocument,
			union([obj({ workspace: WorkspaceId, target: SyncTarget, changes: int(), written: Hashes }), nul()]),
		),
		/** `changes`: how many of them the files had. */
		synced: method(obj({ document: DocumentId, target: SyncTarget, changes: int(), written: Hashes }), nul()),
		/** The next try waits for ten more minutes. `written`: what it wrote before it stopped. */
		syncFailed: method(
			obj({ document: DocumentId, target: SyncTarget, problem: SyncProblem, written: opt(Hashes) }),
			nul(),
		),
		/** Documents with changes, the last of them by `before`, whose sync doesn't wait for a person. */
		dueSyncs: method(obj({ before: EpochMs }), arr(DocumentId)),
		create: method(obj({ document: DocumentId, markdown: str(), author: Author }), nul()),
		restore: method(obj({ document: DocumentId, files: Files }), nul()),
		publish: method(obj({ ...By, next: NewVersion }), obj({ version: VersionNumber })),
		putBack: method(obj({ document: DocumentId, author: Author, thread: Id }), nul()),
		drafts: queries(obj({ person: PersonId, name: str() }), { ofDocument: OfDocument }),
		draft: method(OfPerson, union([Draft, nul()])),
		draftFor: method(obj({ document: DocumentId, answer: Id }), union([Draft, nul()])),
		saveDraft: method(obj({ document: DocumentId, person: PersonId, name: str(), draft: Draft }), nul()),
		dropDraft: method(OfPerson, nul()),
		fixes: queries(Fix, { ofDocument: OfDocument }),
		addFix: method(obj({ ...By, fix: NewFix }), nul()),
		dropFix: method(obj({ document: DocumentId, fix: Id }), nul()),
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
		addQuestion: method(
			obj({ document: DocumentId, person: PersonId, question: str(), level: opt(LevelId) }),
			obj({ answer: Id }),
		),
		fillChange: method(obj({ document: DocumentId, answer: Id, before: str(), after: str() }), nul()),
		fillAnswer: method(obj({ document: DocumentId, answer: Id, body: str() }), nul()),
		discard: method(obj({ document: DocumentId, person: PersonId, answer: Id }), nul()),
		forget: method(obj({ persons: arr(PersonId) }), nul()),
		clear: method(OfDocument, nul()),
	},
});

const VersionsV2 = evolveTable(VersionsV1, (t) =>
	t.json("author", json(Author, { version: 2, migrate: (old) => old as Author })),
);
const Versions = evolveTable(VersionsV2, (t) => t.add("isSmallFix", opt(bool())));

const Sources = marginaliaPlugin.table("sources", {
	version: 1,
	columns: { document: DocumentId, version: int(), markdown: str() },
	key: ["document", "version"],
});

const Threads = evolveTable(ThreadsV1, (t) => t.add("removedIn", opt(int())));

const Places = marginaliaPlugin.table("places", {
	version: 1,
	columns: { document: DocumentId, thread: str(), version: int(), place: json(Place, { version: 1 }) },
	key: ["document", "thread", "version"],
});

const Comments = evolveTable(CommentsV1, (t) =>
	t.json("row", json(Comment, { version: 2, migrate: (old) => old as Comment })),
);

const Log = evolveTable(LogV1, (t) => t.json("row", json(LogEntry, { version: 2, migrate: (old) => old as LogEntry })));

const Drafts = marginaliaPlugin.table("drafts", {
	version: 1,
	columns: { document: DocumentId, person: PersonId, name: str(), base: int(), markdown: str() },
	key: ["document", "person"],
});

const Fixes = marginaliaPlugin.table("fixes", {
	version: 1,
	columns: { document: DocumentId, fix: str(), row: json(Fix, { version: 1 }) },
	key: ["document", "fix"],
});

const Syncs = marginaliaPlugin.table("syncs", {
	version: 1,
	columns: {
		document: DocumentId,
		workspace: WorkspaceId,
		target: json(SyncTarget, { version: 1 }),
		changes: int(),
		changedAt: EpochMs,
		at: opt(EpochMs),
		problem: opt(json(SyncProblem, { version: 1 })),
		written: json(Hashes, { version: 1 }),
	},
	key: ["document"],
});

const Answers = evolveTable(AnswersV1, (t) =>
	t.json("row", json(Answer, { version: 2, migrate: (old) => old as Answer })),
);

const Waits = marginaliaPlugin.table("waits", {
	version: 1,
	columns: { document: DocumentId, subject: str() },
	key: ["document", "subject"],
});

/** `source`: the comment a link stands in, or `TEXT`. */
const Links = marginaliaPlugin.table("links", {
	version: 1,
	columns: {
		document: DocumentId,
		source: str(),
		index: int(),
		to: str(),
		row: json(StoredLink, { version: 1 }),
	},
	key: ["document", "source", "index"],
	indexes: { by_target: ["to", "document", "source", "index"] },
});
const TEXT = "";

type Said = Pick<Static<typeof NewComment>, "body" | "attached" | "answer">;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DiscussionStore, (_params, self) => {
		const versions = self.table(Versions);
		const sources = self.table(Sources);
		const threads = self.table(Threads);
		const places = self.table(Places);
		const comments = self.table(Comments);
		const log = self.table(Log);
		const syncs = self.table(Syncs);
		const answers = self.table(Answers);
		const waits = self.table(Waits);
		const drafts = self.table(Drafts);
		const fixes = self.table(Fixes);
		const links = self.table(Links);

		const placesOf = ({ document }: OfDocument) =>
			query(Places)
				.where((r) => eq(r.document, document))
				.orderBy((r) => r.thread, "asc")
				.orderBy((r) => r.version, "asc");

		const versionsOf = ({ document }: OfDocument) =>
			query(Versions)
				.where((r) => eq(r.document, document))
				.orderBy((r) => r.version, "asc");
		const threadsOf = ({ document }: OfDocument) =>
			query(Threads)
				.where((r) => eq(r.document, document))
				.orderBy((r) => r.thread, "asc");
		const commentsOf = ({ document }: OfDocument) =>
			query(Comments)
				.where((r) => eq(r.document, document))
				.orderBy((r) => r.comment, "asc");
		const logOf = ({ document }: OfDocument) =>
			query(Log)
				.where((r) => eq(r.document, document))
				.orderBy((r) => r.entry, "asc");

		const fixesOf = ({ document }: OfDocument) =>
			query(Fixes)
				.where((r) => eq(r.document, document))
				.orderBy((r) => r.fix, "asc");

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

		const countChange = async (tx: Tx, document: DocumentId) => {
			const sync = await tx.get(syncs, { document });
			if (sync !== undefined) tx.update(syncs, { document }, { changes: sync.changes + 1, changedAt: epochNow() });
		};

		const putLinks = (tx: Tx, document: DocumentId, source: string, thread: string | null, markdown: string) => {
			for (const [index, { document: to, thread: _, ...around }] of linksIn(markdown).entries()) {
				if (to === document) continue;
				tx.put(links, { document, source, index, to, row: { document, thread, ...around } });
			}
		};

		const putTextLinks = (tx: Tx, document: DocumentId, markdown: string) => {
			tx.deleteWhere(links, (r) => and(eq(r.document, document), eq(r.source, TEXT)));
			putLinks(tx, document, TEXT, null, markdown);
		};

		const putComment = (tx: Tx, document: DocumentId, row: Comment) => {
			tx.put(comments, { document, comment: row.comment, row });
			putLinks(tx, document, row.comment, row.thread, row.body);
		};

		const putVersion = (tx: Tx, { markdown, ...row }: Omit<Archive["versions"][number], "at"> & OfDocument) => {
			tx.put(versions, { ...row, at: epochNow() });
			tx.put(sources, { document: row.document, version: row.version, markdown });
			putTextLinks(tx, row.document, markdown);
		};

		const draftOf = async (tx: Tx, document: DocumentId, person: PersonId) => {
			const draft = await tx.get(drafts, { document, person });
			return draft === undefined ? null : { base: draft.base, markdown: draft.markdown };
		};

		const threadOf = async (tx: Tx, document: DocumentId, thread: string) => {
			const row = await tx.get(threads, { document, thread });
			if (row === undefined) throw gone(`thread ${thread}`);
			return row;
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

		/** `chain`, refused for a removed thread: it stays as it was until someone puts it back. */
		const inText = async (tx: Tx, document: DocumentId, level: string) => {
			const levels = await chain(tx, document, level);
			if ((await threadOf(tx, document, levels[0]!.thread)).removedIn !== undefined) {
				throw invalid("args", "marginalia: this thread was removed from the text", {
					message: messages.message("wasRemoved"),
				});
			}
			return levels;
		};

		const levelOf = async (tx: Tx, document: DocumentId, level: string) => (await chain(tx, document, level))[0]!;

		const setSummary = (tx: Tx, document: DocumentId, level: Thread | Comment, summary: Summary) => {
			if (!("comment" in level)) tx.update(threads, { document, thread: level.thread }, { summary });
			else tx.update(comments, { document, comment: level.comment }, { row: { ...level, summary } });
		};

		const record = async (
			tx: Tx,
			document: DocumentId,
			{ thread, ...of }: Thread | Comment,
			what: Pick<LogEntry, "type" | "author" | "summary" | "version">,
		) => {
			const entry = uuidv7();
			const level = "comment" in of ? of.comment : thread;
			tx.put(log, { document, entry, row: { entry, thread, level, ...what, at: epochNow() } });
			await countChange(tx, document);
		};

		const reopened = async (tx: Tx, document: DocumentId, level: Thread | Comment, author: Author) => {
			if (level.summary === null) return;
			setSummary(tx, document, level, null);
			const id = "comment" in level ? level.comment : level.thread;
			const asked = query(Answers).where((r) => eq(r.document, document));
			for (const { answer, row } of await allOf(tx.rows(answers, asked)))
				if (row.level === id) tx.delete(answers, { document, answer });
			await record(tx, document, level, { type: "reopen", author, summary: "" });
		};

		/** What a comment says: its words, or the answer `person` posts, which leaves their answers. */
		const said = async (tx: Tx, document: DocumentId, person: PersonId | undefined, says: Said) => {
			const { body = "", attached = null, answer } = says;
			if (answer === undefined)
				return { question: "", body: attached === null ? words(body) : body.trim(), attached };
			const found = await tx.get(answers, { document, answer });
			if (found === undefined || found.person !== person || !found.row.body) throw gone(`answer ${answer}`);
			tx.delete(answers, { document, answer });
			return { question: found.row.question, body: found.row.body, attached };
		};

		return {
			versions: self.queries(
				versions,
				{ map: ({ document: _, ...row }) => row },
				{
					// The key: the document fixed, then `version`.
					ofDocument: versionsOf,
				},
			),
			threads: self.queries(
				threads,
				{ map: ({ document: _, ...row }) => row },
				{
					// The key: the document fixed, then `thread`, whose ids rise with time.
					ofDocument: threadsOf,
				},
			),
			// The key: the document fixed, then `thread` and `version`.
			places: self.queries(places, { map: ({ place }) => place }, { ofDocument: placesOf }),
			comments: self.queries(
				comments,
				{ map: ({ row }) => row },
				{
					// The key: the document fixed, then `comment`, whose ids rise with time.
					ofDocument: commentsOf,
				},
			),
			log: self.queries(
				log,
				{ map: ({ row }) => row },
				{
					// The key: the document fixed, then `entry`, whose ids rise with time.
					ofDocument: logOf,
				},
			),
			drafts: self.queries(
				drafts,
				{ map: ({ person, name }) => ({ person, name }) },
				{ ofDocument: ({ document }) => query(Drafts).where((r) => eq(r.document, document)) },
			),
			// The key: the document fixed, then `fix`, whose ids rise with time.
			fixes: self.queries(fixes, { map: ({ row }) => row }, { ofDocument: fixesOf }),
			syncs: self.queries(
				syncs,
				{
					map: ({ target, changes, at, problem }) => ({
						to: target,
						changes,
						at: at ?? null,
						problem: problem ?? null,
					}),
				},
				{ ofDocument: ({ document }) => query(Syncs).where((r) => eq(r.document, document)) },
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

			waits: self.queries(
				waits,
				{ map: ({ subject }) => ({ subject }) },
				{ ofDocument: ({ document }) => query(Waits).where((r) => eq(r.document, document)) },
			),
			linksTo: ({ document }, ctx) =>
				self.tx(async (tx) => {
					// Index `by_target`: the target fixed, then the document and the place in it.
					const found = query(Links)
						.where((r) => eq(r.to, document))
						.orderBy((r) => r.document, "asc")
						.orderBy((r) => r.source, "asc")
						.orderBy((r) => r.index, "asc");
					return (await allOf(tx.rows(links, found))).map(({ row }) => row);
				}, ctx),
			setWaiting: ({ document, subject, isWaiting }, ctx) =>
				self.tx(async (tx) => {
					if (isWaiting) tx.put(waits, { document, subject });
					else tx.delete(waits, { document, subject });
					return null;
				}, ctx),

			files: ({ document, name }, ctx) =>
				self.tx(async (tx) => {
					const texts = new Map(
						(
							await allOf(
								tx.rows(
									sources,
									query(Sources).where((r) => eq(r.document, document)),
								),
							)
						).map(({ version, markdown }) => [version, markdown]),
					);
					const archive = archiveFrom(
						{
							document,
							name,
							versions: (await allOf(tx.rows(versions, versionsOf({ document })))).map(
								({ document: _, ...row }) => ({ ...row, markdown: texts.get(row.version)! }),
							),
						},
						{
							threads: await allOf(tx.rows(threads, threadsOf({ document }))),
							places: (await allOf(tx.rows(places, placesOf({ document })))).map(({ place }) => place),
							comments: (await allOf(tx.rows(comments, commentsOf({ document })))).map(({ row }) => row),
							log: (await allOf(tx.rows(log, logOf({ document })))).map(({ row }) => row),
						},
					);
					const sync = await tx.get(syncs, { document });
					const beside = new Map<string, string>();
					if (sync !== undefined) {
						for await (const other of tx.rows(syncs, query(Syncs))) {
							const folder = besideIn(sync.target, other.target);
							if (folder !== undefined) beside.set(other.document, folder);
						}
					}
					return { files: [...filesOf(archive, beside)], changes: sync?.changes ?? 0 };
				}, ctx),
			syncTo: ({ document, workspace, target }, ctx) =>
				self.tx(async (tx) => {
					const sync = await tx.get(syncs, { document });
					if (target === null) {
						if (sync !== undefined) tx.delete(syncs, { document });
						return null;
					}
					const isSamePlace = sync !== undefined && samePlace(sync.target, target);
					tx.put(syncs, {
						document,
						workspace,
						target,
						changes: isSamePlace ? sync.changes : 1,
						changedAt: epochNow(),
						written: isSamePlace ? sync.written : [],
						...(isSamePlace && sync.at !== undefined ? { at: sync.at } : {}),
					});
					return null;
				}, ctx),
			syncOf: ({ document }, ctx) =>
				self.tx(async (tx) => {
					const sync = await tx.get(syncs, { document });
					if (sync === undefined) return null;
					const { workspace, target, changes, written } = sync;
					return { workspace, target, changes, written };
				}, ctx),
			synced: ({ document, target, changes, written }, ctx) =>
				self.tx(async (tx) => {
					const sync = await tx.get(syncs, { document });
					if (sync === undefined || !samePlace(sync.target, target)) return null;
					const { at: _, problem: __, ...row } = sync;
					tx.put(syncs, { ...row, changes: sync.changes - changes, written, at: epochNow() });
					return null;
				}, ctx),
			syncFailed: ({ document, target, ...what }, ctx) =>
				self.tx(async (tx) => {
					const sync = await tx.get(syncs, { document });
					if (sync !== undefined && samePlace(sync.target, target))
						tx.update(syncs, { document }, { ...what, changedAt: epochNow() });
					return null;
				}, ctx),
			dueSyncs: ({ before }, ctx) =>
				self.tx(async (tx) => {
					const due: DocumentId[] = [];
					for await (const { document, changes, changedAt, problem } of tx.rows(syncs, query(Syncs)))
						if (changes > 0 && changedAt <= before && (problem === undefined || RETRIED.has(problem.why)))
							due.push(document);
					return due;
				}, ctx),
			create: ({ document, markdown, author }, ctx) =>
				self.tx(async (tx) => {
					if ((await latest(tx, document)) === 0)
						putVersion(tx, { document, version: 1, markdown, author, note: "" });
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
					putTextLinks(tx, document, archive.versions.at(-1)!.markdown);
					let count = 0;
					for (const { thread: name, on, log: entries } of archive.threads) {
						const thread = importedId(count++, name);
						const ids = new Map([[name, thread]]);
						for (const { id } of entries) ids.set(id, importedId(count++, id));
						const summaries = summariesIn(entries);
						const summaryOf = (level: string): Summary =>
							summaries.has(level) ? { text: summaries.get(level)!, waiting: false } : null;
						const removedIn = removalIn(entries);
						tx.put(threads, {
							document,
							thread,
							summary: summaryOf(name),
							...(removedIn === undefined ? {} : { removedIn }),
						});
						const first = placeAt(texts.get(on.version)!, thread, on.version, on);
						for (const place of placesFrom(first, texts, compare)) putPlace(tx, document, place);
						for (const entry of entries) {
							const id = ids.get(entry.id)!;
							const level = ids.get(entry.level)!;
							if (entry.type !== "comment") {
								const { id: _, author, at, ...what } = entry;
								if (author === undefined || at === undefined) continue;
								tx.put(log, { document, entry: id, row: { ...what, entry: id, thread, level, author, at } });
								continue;
							}
							const { type: _, id: name, attached, body, ...said } = entry;
							const row = {
								...said,
								comment: id,
								thread,
								level,
								replyTo: said.replyTo && ids.get(said.replyTo)!,
								body: attached === null ? body : `${body}\n\n${LOST_CANVAS}`.trim(),
								attached: null,
								asked: false,
								summary: summaryOf(name),
							};
							putComment(tx, document, row);
						}
					}
					return null;
				}, ctx),
			source: ({ document, version }, ctx) =>
				self.tx(async (tx) => {
					const number = version ?? (await latest(tx, document));
					return { version: number, markdown: await sourceOf(tx, document, number) };
				}, ctx),
			publish: ({ document, author, person, next }, ctx) =>
				self.tx(async (tx) => {
					const { base, markdown, note = "", isSmallFix = false, remove = [], fixes: ids = [], isDraft } = next;
					const newest = await latest(tx, document);
					if (newest !== base) {
						throw invalid("args", `marginalia: version ${newest} is newer than ${base}; read it and try again`, {
							message: messages.message("newerVersion"),
						});
					}
					if (isSmallFix && remove.length > 0)
						throw invalid("args", "marginalia: a small fix removes no threads; publish a revision");
					const pending = await allOf(tx.rows(fixes, fixesOf({ document })));
					const taken = ids.map((id) => {
						const found = pending.find(({ fix }) => fix === id);
						if (found === undefined) throw gone(`fix ${id}`);
						return found.row;
					});
					const version = newest + 1;
					const by =
						taken.length === 0
							? ""
							: `Fixes by ${[...new Set(taken.map((fix) => nameOf(fix.author)))].join(", ")}`;
					putVersion(tx, {
						document,
						version,
						markdown,
						author,
						note: [note, by].filter((part) => part !== "").join(". "),
						...(isSmallFix && { isSmallFix }),
					});
					await countChange(tx, document);
					for (const fix of ids) tx.delete(fixes, { document, fix });
					const rest = pending.filter(({ fix }) => !ids.includes(fix)).map(({ row }) => row);
					if (rest.length > 0) {
						const places = placed(rest, await sourceOf(tx, document, newest), markdown);
						for (const fix of rest) {
							const place = places.find((each) => each.fix === fix);
							const row = place ? { ...fix, start: place.start, end: place.end } : { ...fix, isStale: true };
							tx.update(fixes, { document, fix: fix.fix }, { row });
						}
					}
					if (isDraft && person !== undefined) tx.delete(drafts, { document, person });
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
					for (const thread of new Set(remove)) {
						const { summary, removedIn } = await threadOf(tx, document, thread);
						if (removedIn !== undefined) continue;
						tx.update(threads, { document, thread }, { removedIn: version });
						await record(tx, document, { thread, summary }, { type: "remove", author, summary: "", version });
					}
					return { version };
				}, ctx),
			putBack: ({ document, author, thread }, ctx) =>
				self.tx(async (tx) => {
					const { removedIn, ...row } = await threadOf(tx, document, thread);
					if (removedIn === undefined) return null;
					tx.put(threads, row);
					await record(tx, document, row, { type: "restore", author, summary: "" });
					return null;
				}, ctx),
			draft: ({ document, person }, ctx) => self.tx((tx) => draftOf(tx, document, person), ctx),
			draftFor: ({ document, answer }, ctx) =>
				self.tx(async (tx) => {
					const asked = await tx.get(answers, { document, answer });
					return asked === undefined || asked.row.body !== null ? null : draftOf(tx, document, asked.person);
				}, ctx),
			saveDraft: ({ document, person, name, draft: { base, markdown } }, ctx) =>
				self.tx(async (tx) => {
					if ((await sourceOf(tx, document, base)) === markdown) tx.delete(drafts, { document, person });
					else tx.put(drafts, { document, person, name, base, markdown });
					return null;
				}, ctx),
			dropDraft: ({ document, person }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(drafts, { document, person });
					return null;
				}, ctx),
			addFix: ({ document, author, person, fix: { version, start, end, after, answer } }, ctx) =>
				self.tx(async (tx) => {
					const newest = await latest(tx, document);
					if (version !== newest) {
						throw invalid("args", `marginalia: version ${newest} is newer than ${version}`, {
							message: messages.message("newerVersion"),
						});
					}
					const before = (await sourceOf(tx, document, version)).slice(start, end);
					if (before.trim() === "" || before === after) {
						throw invalid("args", "marginalia: the fix changes no words", {
							message: messages.message("noFix"),
						});
					}
					for await (const { row } of tx.rows(fixes, fixesOf({ document }))) {
						if (row.isStale || row.end <= start || end <= row.start) continue;
						throw invalid("args", "marginalia: a pending fix already changes these words", {
							message: messages.message("fixedAlready"),
						});
					}
					const fix = uuidv7();
					tx.put(fixes, { document, fix, row: { fix, author, start, end, before, after, isStale: false } });
					if (answer !== undefined && (await tx.get(answers, { document, answer }))?.person === person)
						tx.delete(answers, { document, answer });
					return null;
				}, ctx),
			dropFix: ({ document, fix }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(fixes, { document, fix });
					return null;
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
					putComment(tx, document, { ...row, ...(await said(tx, document, person, says)), at: epochNow() });
					await countChange(tx, document);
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
					const levels = await inText(tx, document, level);
					for (const each of levels) await reopened(tx, document, each, author);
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
					putComment(tx, document, {
						...row,
						quote: oneLine(quote ?? ""),
						...(await said(tx, document, person, says)),
						at: epochNow(),
					});
					await countChange(tx, document);
					return { comment };
				}, ctx),

			resolve: ({ document, author, level, text }, ctx) =>
				self.tx(async (tx) => {
					const found = (await inText(tx, document, level))[0]!;
					const summary = text.trim();
					const isResolved = found.summary !== null;
					if (isResolved && summary === "") return null;
					setSummary(tx, document, found, { text: summary, waiting: false });
					await record(tx, document, found, { type: isResolved ? "summary" : "resolve", author, summary });
					return null;
				}, ctx),
			reopen: ({ document, author, level }, ctx) =>
				self.tx(async (tx) => {
					await reopened(tx, document, (await inText(tx, document, level))[0]!, author);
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
					await record(tx, document, found, { type: "summary", author, summary });
					return null;
				}, ctx),

			addQuestion: ({ document, person, question, level }, ctx) =>
				self.tx(async (tx) => {
					if (level !== undefined && (await inText(tx, document, level))[0]!.summary === null)
						throw notResolved(level);
					const answer = uuidv7();
					const row = { answer, question: words(question), body: null, ...(level !== undefined && { level }) };
					tx.put(answers, { document, answer, person, row });
					return { answer };
				}, ctx),
			fillChange: ({ document, answer, before, after }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(answers, { document, answer });
					if (found?.row.level === undefined || found.row.body !== null) throw gone(`question ${answer}`);
					const markdown = await sourceOf(tx, document, await latest(tx, document));
					if (onlyPlace(markdown, before) === undefined)
						throw invalid("args", "marginalia: `before` is not in the newest version's Markdown exactly once");
					if (before === after) throw invalid("args", "marginalia: `after` changes nothing");
					tx.update(answers, { document, answer }, { row: { ...found.row, body: "", change: { before, after } } });
					return null;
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
					tx.deleteWhere(drafts, (r) => inArray(r.person, persons));
					return null;
				}, ctx),
			clear: ({ document }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(versions, (r) => eq(r.document, document));
					tx.deleteWhere(sources, (r) => eq(r.document, document));
					tx.deleteWhere(threads, (r) => eq(r.document, document));
					tx.deleteWhere(places, (r) => eq(r.document, document));
					tx.deleteWhere(comments, (r) => eq(r.document, document));
					tx.deleteWhere(syncs, (r) => eq(r.document, document));
					tx.deleteWhere(log, (r) => eq(r.document, document));
					tx.deleteWhere(answers, (r) => eq(r.document, document));
					tx.deleteWhere(waits, (r) => eq(r.document, document));
					tx.deleteWhere(drafts, (r) => eq(r.document, document));
					tx.deleteWhere(fixes, (r) => eq(r.document, document));
					tx.deleteWhere(links, (r) => eq(r.document, document));
					return null;
				}, ctx),
		};
	});
}

async function allOf<T>(rows: AsyncIterable<T>): Promise<readonly T[]> {
	const all: T[] = [];
	for await (const row of rows) all.push(row);
	return all;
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

/** What passes without a person: a machine that is off, a remote that is down. */
const RETRIED: ReadonlySet<SyncProblem["why"]> = new Set(["unreachable", "push"]);

const samePlace = (a: SyncTarget, b: SyncTarget) =>
	a.machine === b.machine && a.repository === b.repository && a.folder === b.folder && a.branch === b.branch;

/** The folder of `other` when it is next to that of `here`. */
function besideIn(here: SyncTarget, other: SyncTarget): string | undefined {
	const [parent, folder] = [here.folder, other.folder].map((path) => path.split("/"));
	const name = folder!.pop()!;
	parent!.pop();
	const isBeside = samePlace({ ...here, folder: parent!.join("/") }, { ...other, folder: folder!.join("/") });
	return isBeside && here.folder !== other.folder ? name : undefined;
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
	invalid("args", `marginalia: ${level} is not resolved, or nobody waits for its summary now`, {
		message: messages.message("gone"),
	});
