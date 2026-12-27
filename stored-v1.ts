import { bool, EpochMs, int, json, nul, obj, oneOf, str, ThingId, union } from "@earendil-works/pi-roam/v1";
import { DocumentId } from "./contract.ts";
import { marginaliaPlugin } from "./plugin.ts";

// What 0.1 and 0.2 stored. Pi Roam refuses a store whose first version changed, so these never do.

const Id = str({ min: 1, max: 100 });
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
	summary: union([nul(), obj({ text: str(), waiting: bool() })]),
	at: EpochMs,
});

export const CommentsV1 = marginaliaPlugin.table("comments", {
	version: 1,
	columns: { document: DocumentId, comment: str(), row: json(Comment, { version: 1 }) },
	key: ["document", "comment"],
});
