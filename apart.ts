import { method, nul, obj, PersonId, Session, SessionId, type Static, str, unknown } from "@earendil-works/pi-roam/v1";
import { DocumentId } from "./contract.ts";
import { marginaliaPlugin } from "./plugin.ts";

/** A question of someone who may not write to the session's agent. `subject`: the comment, answer or level it is for. */
export const Question = obj({
	document: DocumentId,
	title: str(),
	subject: str(),
	person: PersonId,
	name: str(),
	words: str(),
});
export type Question = Static<typeof Question>;

/** Asks the session's agent in a conversation of its own, where it gets approval before it does more than answer. */
export const AskApart = marginaliaPlugin.remote("ask-apart", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		ask: method(
			obj({ question: Question, text: str(), entry: obj({ kind: str(), data: unknown() }), requestId: str() }),
			nul(),
		),
	},
});
