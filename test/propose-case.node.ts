import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { type DocumentId, DocumentKind } from "../contract.ts";
import { DiscussionStore } from "../store.ts";

const by = { kind: "system", as: "owner" } as const;

/** Makes a document in a session of `team`, where the agent can be asked. */
export async function inSession(team: WorkspaceId, markdown: string) {
	return caseServer().host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const place = { workspace: team, name: "Planning", input: {}, by };
		const { workspace } = await makeWorkspace(things, SessionWorkspace, place, ctx);
		const { thing } = await makeThing(
			things,
			DocumentKind,
			{ workspace, name: "Queue", input: { markdown }, by },
			ctx,
		);
		return { workspace, document: thing };
	}, context);
}

/** Writes what the agent's `propose` tool would. */
export async function propose(change: {
	readonly document: DocumentId;
	readonly answer: string;
	readonly before: string;
	readonly after: string;
}) {
	await caseServer().host.root(async (ctx) => (await ctx.get(DiscussionStore, {})).fillChange(change, ctx), context);
}
