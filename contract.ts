import {
	admin,
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	listOf,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	type RequestId,
	type Static,
	str,
	ThingId,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { marginaliaPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

const MARKDOWN_MAX = 1024 * 1024;
export const COMMENT_MAX = 20_000;
const QUESTION_MAX = 4_000;

const Id = str({ min: 1, max: 100 });
const Position = int({ min: 0, max: MARKDOWN_MAX });
export const VersionNumber = int({ min: 1, max: 1_000_000 });
export const Markdown = str({ max: MARKDOWN_MAX });
export const CommentBody = str({ min: 1, max: COMMENT_MAX });

/** A saved discussion's files, `path` relative to its folder. */
export const Files = arr(obj({ path: str({ max: 500 }), content: str() }));

/** A level holds comments: a thread, or the side thread under one comment. Its id is that thread's or comment's. */
export const LevelId = Id;

/** `imported`: the name came with a file, and names no one here. */
export const Author = obj({ kind: oneOf("person", "agent"), name: str(), imported: opt(bool()) });
export type Author = Static<typeof Author>;

/** What a resolved level says. `waiting`: an agent was asked for the text and hasn't answered. */
export const Summary = union([nul(), obj({ text: str(), waiting: bool() })]);
export type Summary = Static<typeof Summary>;

/** Versions without `isSmallFix` are revisions. */
export const Version = obj({
	version: VersionNumber,
	author: Author,
	note: str(),
	at: EpochMs,
	isSmallFix: opt(bool()),
});
export type Version = Static<typeof Version>;

/** `removedIn`: the version whose publishing took it out of the text. It still shows in the ones before. */
export const Thread = obj({ thread: Id, summary: Summary, removedIn: opt(VersionNumber) });
export type Thread = Static<typeof Thread>;

/** Where a thread's words are in one version. `quote` is null once they are gone, `start` then the closest text left. */
export const Place = obj({
	thread: Id,
	version: VersionNumber,
	start: int(),
	end: int(),
	quote: union([str(), nul()]),
	diagram: bool(),
});
export type Place = Static<typeof Place>;

export const Comment = obj({
	comment: Id,
	thread: Id,
	level: LevelId,
	replyTo: union([Id, nul()]),
	author: Author,
	quote: str(),
	/** What a person asked, for a comment that is an agent's answer. */
	question: str(),
	body: str(),
	/** A thing of the same place shown in the comment: a canvas, or anything else with a view. */
	attached: union([ThingId, nul()]),
	/** Someone asked the agent to reply to it. */
	asked: bool(),
	summary: Summary,
	/** The one its author was reading. Comments from before 0.3 and imported ones have none. */
	version: opt(VersionNumber),
	at: EpochMs,
});
export type Comment = Static<typeof Comment>;

/**
 * What happened to a level besides its comments. `summary`: one written after the level was resolved. Its id sorts among
 * the comments' ids by time. Levels resolved before 0.3 and imported ones have no `resolve`.
 */
export const LogEntry = obj({
	entry: Id,
	thread: Id,
	level: LevelId,
	type: oneOf("resolve", "summary", "reopen", "remove", "restore"),
	author: Author,
	summary: str(),
	/** The one a `remove` came with. */
	version: opt(VersionNumber),
	at: EpochMs,
});
export type LogEntry = Static<typeof LogEntry>;

/** Someone who has a draft of the next version. Only they read it. */
export const Drafter = obj({ name: str(), isYou: bool() });
export type Drafter = Static<typeof Drafter>;

export const Draft = obj({ base: VersionNumber, markdown: Markdown });

export const FIX_MAX = 20_000;

/** New words for a passage of the newest version, `start` and `end` in its Markdown. `answer`: the caller's one that proposed them. */
export const NewFix = obj({
	version: VersionNumber,
	start: Position,
	end: Position,
	after: str({ max: FIX_MAX }),
	answer: opt(Id),
});

/** A fix on the list that all Editors share. `isStale`: the words it changes are no longer as they were. */
export const Fix = obj({
	fix: Id,
	author: Author,
	start: int(),
	end: int(),
	before: str(),
	after: str(),
	isStale: bool(),
});
export type Fix = Static<typeof Fix>;

/** Where a discussion is copied to. `branch`: commits go there and the working copy stays as it is. */
export const SyncTarget = obj({
	machine: MachineId,
	repository: str({ min: 1, max: 4_096 }),
	folder: str({ min: 1, max: 500 }),
	branch: union([str({ min: 1, max: 200 }), nul()]),
	isPushed: bool(),
});
export type SyncTarget = Static<typeof SyncTarget>;

/** Why the last sync stopped. `details`: the file it is about, or what git said. */
export const SyncProblem = obj({
	why: oneOf("unreachable", "edited", "taken", "checkedOut", "push", "failed"),
	details: str(),
});
export type SyncProblem = Static<typeof SyncProblem>;

export const Sync = obj({
	to: SyncTarget,
	/** How much was said or saved since the last sync. */
	changes: int(),
	at: union([EpochMs, nul()]),
	problem: union([SyncProblem, nul()]),
});
export type Sync = Static<typeof Sync>;

/** A link to this document. `thread`: the one it is in, or null when it is in the text of `document`. */
export const Backlink = obj({
	document: ThingId,
	name: str(),
	thread: union([Id, nul()]),
	before: str(),
	words: str(),
	after: str(),
});
export type Backlink = Static<typeof Backlink>;

/**
 * An agent's answer to one person's question, listed only for them until they post it. `body` is null while it is awaited.
 * `level`: the resolved one they want the text to follow. `change`: the Markdown that the agent proposes for that, and
 * `body` is empty then.
 */
export const Answer = obj({
	answer: Id,
	question: str(),
	body: union([str(), nul()]),
	level: opt(LevelId),
	change: opt(obj({ before: str(), after: str() })),
});
export type Answer = Static<typeof Answer>;

/** A comment, answer or level whose agent stopped until someone approves what it wants to do. */
export const Wait = obj({ subject: Id });

/** What the agent may do for one person without asking: `run` any tool, `read` the project's files, or only answer. */
export const Leave = oneOf("answer", "read", "run");
export type Leave = Static<typeof Leave>;

export const ProjectReader = marginaliaPlugin.role("project-reader", { label: messages.message("roleReads") });
export const CommandRunner = marginaliaPlugin.role("command-runner", { label: messages.message("roleRuns") });
export const Approver = marginaliaPlugin.role("approver", { label: messages.message("roleApproves") });

/** What a comment says: words, a thing it shows, or one of the caller's answers. */
const Said = { body: opt(CommentBody), attached: opt(ThingId), answer: opt(Id) };

export const NewThread = obj({ version: VersionNumber, start: Position, end: Position, ...Said });
export const NewComment = obj({
	level: LevelId,
	version: VersionNumber,
	replyTo: opt(Id),
	quote: opt(str({ max: 2_000 })),
	...Said,
});
export const Question = obj({
	question: str({ min: 1, max: QUESTION_MAX }),
	version: VersionNumber,
	level: opt(LevelId),
	quote: opt(str({ max: 2_000 })),
	/** It is also about the asker's draft, which the agent then reads. */
	isOnDraft: opt(bool()),
});
export type Question = Static<typeof Question>;

export const NewVersion = obj({
	base: VersionNumber,
	markdown: Markdown,
	note: opt(str({ max: 300 })),
	isSmallFix: opt(bool()),
	/** The threads that leave the text. A small fix removes none. */
	remove: opt(arr(Id)),
	/** The pending fixes that `markdown` has in it. */
	fixes: opt(arr(Id)),
	/** It is the caller's draft, which they no longer need. */
	isDraft: opt(bool()),
});

/** A request in a session's transcript: a private question, a comment to reply to, a level to summarize, or one the text should follow. */
export type RequestData = {
	readonly document: string;
	readonly name: string;
	readonly kind: "question" | "comment" | "summary" | "change";
	readonly words: string;
};
export const RequestEntry = marginaliaPlugin.entry<RequestData>("request");

export const DocumentView = marginaliaPlugin.view("document");

/** May the agent run `call` to answer `question`? It goes to the people who approve commands, by name. */
export const ToolApproval = marginaliaPlugin.request("tool", {
	version: 1,
	input: obj({ document: str(), person: str(), question: str(), call: str() }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	lasts: 24 * 60 * 60_000,
	title: messages.message("approvalTitle"),
	describe: ({ document, person, question, call }) =>
		`Run: ${call}\n\nFor ${person}, who asked in "${document}": ${question}`,
	waiting: "Waiting for someone to approve this",
});

export const DocumentKind = marginaliaPlugin.thing("document", {
	version: 6,
	make: { atLeast: editor },
	/** `files`: a discussion saved in a repository, instead of a first text. */
	input: obj({ markdown: opt(Markdown), files: opt(Files) }),
	state: {
		versions: listOf(Version),
		threads: listOf(Thread),
		places: listOf(Place),
		comments: listOf(Comment),
		log: listOf(LogEntry),
		answers: listOf(Answer),
		sync: union([Sync, nul()]),
		waits: listOf(Wait),
		drafters: arr(Drafter),
		fixes: listOf(Fix),
	},
	methods: {
		source: method(obj({ version: opt(VersionNumber) }), obj({ version: VersionNumber, markdown: str() })),
		/** The discussion as files for a repository. */
		files: method(obj({}), Files),
		/** The links to this document from others that the caller may read. */
		linkedFrom: method(obj({}), arr(Backlink)),
		/** `null` stops the syncing and leaves the files. */
		syncTo: method(obj({ target: union([SyncTarget, nul()]) }), nul()),
		/** `overwrite`: also over files that someone edited by hand. */
		syncNow: method(obj({ overwrite: opt(bool()) }), nul()),
		startThread: method(NewThread, obj({ thread: Id, comment: Id })),
		reply: method(NewComment, obj({ comment: Id })),
		resolve: method(obj({ level: LevelId, summary: opt(CommentBody) }), nul()),
		reopen: method(obj({ level: LevelId }), nul()),
		/** Asks the session's agent to summarize a resolved level. */
		requestSummary: method(obj({ level: LevelId }), nul()),
		/** Asks the session's agent to reply to a comment, for everyone to read. */
		callAgent: method(obj({ comment: Id }), nul()),
		ask: method(Question, obj({ answer: Id })),
		discard: method(obj({ answer: Id }), nul()),
		/** The caller's draft. */
		draft: method(obj({}), union([Draft, nul()])),
		/** One that says what its version says is no draft. */
		saveDraft: method(Draft, nul()),
		dropDraft: method(obj({}), nul()),
		/** Asks the session's agent for new words that say what a resolved level came to. */
		proposeChange: method(obj({ level: LevelId }), obj({ answer: Id })),
		addFix: method(NewFix, nul()),
		dropFix: method(obj({ fix: Id }), nul()),
		publish: method(NewVersion, obj({ version: VersionNumber })),
		/** Puts a removed thread back into the text. */
		putBack: method(obj({ thread: Id }), nul()),
		fillAnswer: method(obj({ answer: Id, body: CommentBody }), nul()),
		/** Proposes `after` for `before`, which is in the newest version's Markdown once. */
		fillChange: method(
			obj({ answer: Id, before: str({ min: 1, max: FIX_MAX }), after: str({ max: FIX_MAX }) }),
			nul(),
		),
		/** Writes a summary someone waits for. Refused once the level was reopened. */
		fillSummary: method(obj({ level: LevelId, summary: CommentBody }), nul()),
		/** The draft that a question nobody answered yet is about. */
		draftFor: method(obj({ answer: Id }), union([Draft, nul()])),
		/** `approvers`: who can approve the rest now. */
		leaveOf: method(obj({ person: PersonId }), obj({ leave: Leave, approvers: arr(PersonId) })),
		/** Whether someone who approves commands now said yes. */
		isApproved: method(obj({ request: str<RequestId>() }), bool()),
		setWaiting: method(obj({ subject: Id, isWaiting: bool() }), nul()),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				"versions",
				"threads",
				"places",
				"comments",
				"log",
				"sync",
				"waits",
				"drafters",
				"source",
				"linkedFrom",
				"files",
			],
			atLeast: viewer,
		},
		comment: {
			label: messages.message("tickComment"),
			gives: ["read", "startThread", "reply", "resolve", "reopen"],
			atLeast: participant,
		},
		consult: {
			label: messages.message("tickConsult"),
			for: "people",
			gives: ["read", "answers", "ask", "discard", "callAgent", "requestSummary"],
			atLeast: participant,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: [
				"read",
				"draft",
				"saveDraft",
				"dropDraft",
				"fixes",
				"proposeChange",
				"addFix",
				"dropFix",
				"publish",
				"putBack",
				"syncNow",
			],
			atLeast: editor,
		},
		manage: { label: messages.message("tickManage"), for: "people", gives: ["read", "syncTo"], atLeast: admin },
		assist: {
			label: messages.message("tickAssist"),
			for: "agents",
			gives: ["read", "draftFor", "fillAnswer", "fillChange", "fillSummary", "leaveOf", "isApproved", "setWaiting"],
			atLeast: participant,
		},
		project: { label: messages.message("roleReads"), for: "people", atLeast: [admin, ProjectReader] },
		commands: { label: messages.message("roleRuns"), for: "people", atLeast: [admin, CommandRunner] },
		approve: { label: messages.message("roleApproves"), for: "people", atLeast: [admin, Approver] },
	},
});

export type DocumentId = IdOf<typeof DocumentKind>;
export const DocumentId = str<DocumentId>();

/** Every document a person may open, the newest first. */
export const AllDocuments = marginaliaPlugin.selection("all", {
	kinds: [DocumentKind],
	depth: "everything",
	sort: [{ by: "madeAt", dir: "desc" }],
});
