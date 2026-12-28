import {
	bool,
	EpochMs,
	int,
	json,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { DocumentId } from "./contract.ts";
import { marginaliaPlugin } from "./plugin.ts";

// What tables stored first. Pi Roam refuses a store whose first version changed, so these never do.

const Id = str({ min: 1, max: 100 });
const Summary = union([nul(), obj({ text: str(), waiting: bool() })]);
const Author = obj({ kind: oneOf("person", "agent"), name: str() });

export const VersionsV1 = marginaliaPlugin.table("versions", {
	version: 1,
	columns: {
		document: DocumentId,
		version: int(),
		author: json(Author, { version: 1 }),
		note: str(),
		at: EpochMs,
	},
	key: ["document", "version"],
});

const Comment = obj({
	comment: Id,
	thread: Id,
	level: Id,
	replyTo: union([Id, nul()]),
	author: Author,
	quote: str(),
	question: str(),
	body: str(),
	attached: union([ThingId, nul()]),
	asked: bool(),
	summary: Summary,
	at: EpochMs,
});

export const CommentsV1 = marginaliaPlugin.table("comments", {
	version: 1,
	columns: { document: DocumentId, comment: str(), row: json(Comment, { version: 1 }) },
	key: ["document", "comment"],
});

export const ThreadsV1 = marginaliaPlugin.table("threads", {
	version: 1,
	columns: { document: DocumentId, thread: str(), summary: json(Summary, { version: 1 }) },
	key: ["document", "thread"],
});

const LogEntry = obj({
	entry: Id,
	thread: Id,
	level: Id,
	type: oneOf("resolve", "summary", "reopen", "remove", "restore"),
	author: obj({ kind: oneOf("person", "agent"), name: str(), imported: opt(bool()) }),
	summary: str(),
	at: EpochMs,
});

export const LogV1 = marginaliaPlugin.table("log", {
	version: 1,
	columns: { document: DocumentId, entry: str(), row: json(LogEntry, { version: 1 }) },
	key: ["document", "entry"],
});

export const AnswersV1 = marginaliaPlugin.table("answers", {
	version: 1,
	columns: {
		document: DocumentId,
		answer: str(),
		person: PersonId,
		row: json(obj({ answer: Id, question: str(), body: union([str(), nul()]) }), { version: 1 }),
	},
	key: ["document", "answer"],
	indexes: { by_person: ["document", "person", "answer"] },
});
