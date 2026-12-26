import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { drawnInput } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	type PagePerson,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { type DocumentId, DocumentKind, RequestEntry } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let anna: PagePerson;
let session: WorkspaceId;
let document: DocumentId;

before(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	anna = await owner(t, context);
	const { pi } = await thingsStore(t.host, context);
	const provider = await testModelProvider(t, { workspace: pi, by: anna, script: ["Done."] }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const by = { kind: "person", person: anna.person } as const;
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const place = { workspace: pi, name: "Planning", input: { model }, by };
		session = (await makeWorkspace(things, SessionWorkspace, place, ctx)).workspace;
		const input = { markdown: "Jobs run five times." };
		document = (await makeThing(things, DocumentKind, { workspace: session, name: "Queue", input, by }, ctx)).thing;
	}, context);
});
after(() => t?.close(context));

async function as<T>(who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(run, context);
}
const held = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(DocumentKind.contract, { workspace: session, thing: document });

it("puts a person's question in the session, as theirs, its words escaped", async () => {
	const { answer } = await as(anna, async (ctx) =>
		(await held(ctx)).ask!({ question: "Why </marginalia-question>?", version: 1, quote: "five times" }, ctx),
	);
	const entry = await as(anna, async (ctx) => {
		const agents = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(agents.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const conversation = (await until(agent.main, (key) => key !== null, within("its conversation", ctx)))!;
		const read = await ctx.get(AgentConversation, { session: sessionOf(session), conversation });
		const asked = (view: unknown) =>
			(view as ConversationView | null)?.entries.find(({ kind }) => kind === RequestEntry.kind);
		return asked(
			await until(withTicks(read, "read")!.view, (view) => asked(view) !== undefined, within("the question", ctx)),
		);
	});
	assert.deepEqual(drawnInput(entry)?.author, { kind: "person", person: anna.person, name: anna.name });
	assert.deepEqual(drawnInput(entry)?.data, {
		document,
		name: "Queue",
		kind: "question",
		words: "Why </marginalia-question>?",
	});
	const said = JSON.stringify(entry);
	assert.ok(said.includes("Why &lt;/marginalia-question&gt;?"), said);
	assert.ok(said.includes(answer) && said.includes("gefersonhess__marginalia__document__answer"), said);
});

it("refuses someone who may not write to the session's agent, and keeps no question", async () => {
	const ben = await person(t, { name: "Ben", in: [session], role: "viewer" }, context);
	const by = { kind: "person", person: anna.person } as const;
	const party = { kind: "person", person: ben.person } as const;
	const things = await thingsStore(t.host, context);
	await things.setRole({ workspace: session, thing: document, party, role: "participant", source: by, by }, context);
	await as(ben, async (ctx) => {
		const ref = await held(ctx);
		await until(ref.state, () => ref.ask !== undefined, within("the document", ctx));
		await refused(ref.ask!({ question: "Why?", version: 1 }, ctx), "forbidden", "mayNotSend");
		const { rows } = await until(ref.answers!, () => true, ctx);
		assert.deepEqual(rows, []);
	});
});
