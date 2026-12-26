import {
	agentTool,
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type KindName,
	type PiRoamPrincipal,
	sessionOf,
	until,
	uuidv7,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type DocumentId, DocumentKind, type RequestData, RequestEntry } from "./contract.ts";
import { messages } from "./messages.ts";

export type Desk = {
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	readonly workspace: WorkspaceId;
	readonly document: DocumentId;
	/** What the caller sees at `workspace`: a document at depth 0 lives there. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
	readonly place: Watchable<KindName | null>;
};

/** Sends a person's request to the main agent of the session the document lives in, as that person. */
export async function request(
	{ host, workspace, document, given, place }: Desk,
	{ kind, words, about }: Pick<RequestData, "kind" | "words"> & { readonly about: Readonly<Record<string, string>> },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const { principal } = ctx;
	if (principal?.kind !== "person") throw forbidden("marginalia: only a person asks the agent");
	const answers = await until(given, () => true, ctx);
	const here = Object.hasOwn(answers, document) ? answers[document] : undefined;
	if (here?.depth !== 0 || (await until(place, () => true, ctx)) !== SessionWorkspace.name) {
		throw invalid("args", "marginalia: this document lives in no session", {
			message: messages.message("noSession"),
		});
	}
	const session = sessionOf(workspace);
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	try {
		const answer = await until(access.answer, (now) => now !== undefined, ctx);
		if (!answer?.ticks.includes("send")) {
			throw forbidden("marginalia: you may not send to this session's agent", {
				message: messages.message("mayNotSend"),
			});
		}
	} finally {
		access.release();
	}
	const data: RequestData = { document, name: here.name, kind, words };
	await host.root(
		async (root) =>
			(await root.get(SessionControl, { session })).send(
				{
					text: requestText({ document, name: here.name, ...about }, kind, words),
					author: { kind: "person", person: principal.person, name: principal.name },
					entry: { kind: RequestEntry.kind, data },
					requestId: `${document}:${uuidv7()}`,
					whenBusy: "followUp",
				},
				root,
			),
		ctx,
	);
}

const HOW = {
	question: `Read the document and its threads, then answer with ${agentTool(DocumentKind.name, "answer")}.`,
	comment: `Read the document and this thread, then answer once with ${agentTool(DocumentKind.name, "reply")}.`,
	summary: `Read the threads, then write the summary with ${agentTool(DocumentKind.name, "summarize")}.`,
} as const;

function requestText(about: Readonly<Record<string, string>>, kind: RequestData["kind"], words: string): string {
	const attributes = Object.entries(about).map(([name, value]) => ` ${name}="${escaped(value)}"`);
	return `<marginalia-${kind}${attributes.join("")}>\n${escaped(words)}\n</marginalia-${kind}>\n${HOW[kind]}`;
}

function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
