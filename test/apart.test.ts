import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentTool,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type PluginRole,
	type Reference,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Approver, CommandRunner, type DocumentId, DocumentKind, ProjectReader } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TEXT = "# Queue\n\nFailed jobs retry three times.";
const REPLY = agentTool(DocumentKind.name, "reply");

let t: TestServer;
let folder: string;
let owner: PagePerson;
let ben: PagePerson;
let cyn: PagePerson;
let home: WorkspaceId;
let at: { readonly workspace: WorkspaceId; readonly thing: DocumentId };
let session: SessionId;

const asServer = <T>(run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(run, context);
const as = async <T>(who: PagePerson, run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	(await t.client(who, context)).root(run, context);

before(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "marginalia-apart-")));
	await writeFile(join(folder, "notes.txt"), "Three was a guess.");
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	home = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const workspace = await things.pi({}, ctx);
		const input = { folder: ids.folder(folder) };
		return (await makeWorkspace(things, Project, { workspace, name: "Home", input, by }, ctx)).workspace;
	});
});
after(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

beforeEach(async () => {
	at = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: home, name: "Queue", input: {}, by },
			ctx,
		);
		const made = { workspace, name: "Job queue", input: { markdown: TEXT }, by };
		return { workspace, thing: (await makeThing(things, DocumentKind, made, ctx)).thing };
	});
	session = sessionOf(at.workspace);
	ben = await person(t, { name: "Ben" }, context);
	cyn = await person(t, { name: "Cyn", in: [at.workspace], role: "participant" }, context);
	await share((ref, ctx) =>
		ref.setRole({ party: { kind: "person", person: ben.person }, role: "participant", thing: at.thing }, ctx),
	);
});

const shareIn = async (ctx: Ctx<PiRoamPrincipal>) =>
	withTicks(await ctx.get(Workspace, { workspace: at.workspace }), "share")!;
type Share = Awaited<ReturnType<typeof shareIn>>;
const share = (run: (ref: Share, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>) =>
	as(owner, async (ctx) => {
		await run(await shareIn(ctx), ctx);
	});
const permit = (who: PagePerson, extra: PluginRole, on = true) =>
	share((ref, ctx) =>
		ref.setRoleExtra({ party: { kind: "person", person: who.person }, extra: extra.name, on, thing: at.thing }, ctx),
	);

type Held = Reference<typeof DocumentKind.contract>;
const inDocument = <T>(who: PagePerson, run: (ref: Held, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	as(who, async (ctx) => {
		const ref = await ctx.get(DocumentKind.contract, at);
		await until(ref.state, () => ref.callAgent !== undefined, within("the document", ctx));
		return run(ref, ctx);
	});

/** Ben asks the agent for a reply. It runs `code` as a script, then replies with what that gave. */
async function benAsks(code: string) {
	return inDocument(ben, async (ref, ctx) => {
		const { thread, comment } = await ref.startThread!({ version: 1, start: 6, end: 17, body: "Why three?" }, ctx);
		const reply = `{ document: "${at.thing}", level: "${thread}", version: 1, body: said }`;
		const script = `let said; try { said = String(await (async () => { ${code} })()); } catch (error) { said = "Refused: " + error.message; }
await tools.${REPLY}(${reply});`;
		await scripted([callAnswer("codemode", { code: script }), "Done."]);
		await ref.callAgent!({ comment }, ctx);
		return comment;
	});
}
async function scripted(script: readonly string[]) {
	const provider = await testModelProvider(t, { workspace: at.workspace, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	await as(owner, async (ctx) => {
		await withTicks((await agentIn(ctx)).agent, "configure")!.setModel({ model }, ctx);
	});
}
async function agentIn(ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: at.workspace, kind: AgentKind.name, from: "" });
	const { rows } = await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx));
	const agent = await ctx.get(AgentKind.contract, { workspace: at.workspace, thing: idOf(AgentKind, rows[0]!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return { agent, main };
}
const theReply = () =>
	inDocument(ben, async (ref, ctx) => {
		const { rows } = await until(ref.comments!, (list) => list.rows.length === 2, within("the reply", ctx));
		return rows[1]!.body;
	});
const waiting = (is: boolean) =>
	inDocument(ben, async (ref, ctx) => {
		const { rows } = await until(ref.waits!, (list) => list.rows.length === (is ? 1 : 0), within("the wait", ctx));
		return rows[0]?.subject;
	});
const requestsOf = (who: PagePerson) =>
	as(who, async (ctx) => (await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx)).rows);
const answer = (who: PagePerson, allow: boolean) =>
	as(who, async (ctx) => {
		const [row] = await requestsOf(who);
		await (await ctx.get(Request, { request: row!.request })).answer!({ answer: { allow } }, ctx);
	});

const TOUCH = 'await tools.bash({ command: "touch ran.txt" }); return "It ran.";';
const ran = () => existsSync(join(folder, "ran.txt"));

describe("asking without a place in the session", { timeout: 60_000 }, () => {
	beforeEach(() => rm(join(folder, "ran.txt"), { force: true }));

	it("answers from the document without asking anyone", async () => {
		await benAsks(
			`return (await tools.${agentTool(DocumentKind.name, "read")}({ document: "${at.thing}" })).markdown;`,
		);
		assert.equal(await theReply(), TEXT);
		assert.deepEqual(await requestsOf(owner), []);
	});

	it("answers a private question for its asker alone", async () => {
		await inDocument(ben, async (ref, ctx) => {
			await scripted(["Done."]);
			const { answer } = await ref.ask!({ question: "Why three?", version: 1 }, ctx);
			const { rows } = await until(ref.answers!, (list) => list.rows.length === 1, within("the question", ctx));
			assert.deepEqual(rows, [{ answer, question: "Why three?", body: null }]);
		});
		await inDocument(cyn, async (ref, ctx) =>
			assert.deepEqual((await until(ref.answers!, () => true, within("the answers", ctx))).rows, []),
		);
	});

	it("runs a command, also one inside a script, once someone who approves commands said yes", async () => {
		await permit(cyn, Approver);
		const dan = await person(t, { name: "Dan", in: [at.workspace], role: "participant" }, context);
		const comment = await benAsks(TOUCH);
		assert.equal(await waiting(true), comment);
		assert.equal(ran(), false);
		assert.equal((await requestsOf(cyn)).length, 1);
		assert.deepEqual(await requestsOf(dan), [], "only those who approve commands are asked");
		await answer(cyn, true);
		assert.equal(await theReply(), "It ran.");
		assert.equal(ran(), true);
		await waiting(false);
	});

	it("asks someone who approves commands through a group", async () => {
		const store = await thingsStore(t.host, context);
		const by = { kind: "person", person: owner.person } as const;
		const group = await store.makeGroup({ name: "Maintainers", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group, person: cyn.person, source: by }, context);
		await share((ref, ctx) =>
			ref.setRole({ party: { kind: "group", group }, role: "participant", thing: at.thing }, ctx),
		);
		await share((ref, ctx) =>
			ref.setRoleExtra({ party: { kind: "group", group }, extra: Approver.name, on: true, thing: at.thing }, ctx),
		);
		await benAsks(TOUCH);
		await waiting(true);
		await answer(cyn, true);
		assert.equal(await theReply(), "It ran.");
	});

	it("answers without the command after a no", async () => {
		await benAsks(TOUCH);
		await waiting(true);
		await answer(owner, false);
		assert.match(await theReply(), /Refused: .*wasn't approved/);
		assert.equal(ran(), false);
	});

	it("doesn't count a yes from someone who lost the permission", async () => {
		await permit(cyn, Approver);
		await benAsks(TOUCH);
		await waiting(true);
		await permit(cyn, Approver, false);
		await answer(cyn, true);
		assert.match(await theReply(), /Refused/);
		assert.equal(ran(), false);
	});

	it("reads the project, and only that, for someone who may have it read", async () => {
		await permit(ben, ProjectReader);
		await benAsks('return JSON.stringify(await tools.read({ path: "notes.txt" }));');
		assert.match(await theReply(), /Three was a guess/);
		await benAsks('return JSON.stringify(await tools.read({ path: "../secret.txt" }));');
		await waiting(true);
		await answer(owner, false);
	});

	it("runs commands for someone who may have them run", async () => {
		await permit(ben, CommandRunner);
		await benAsks(TOUCH);
		assert.equal(await theReply(), "It ran.");
		assert.deepEqual(await requestsOf(owner), []);
	});

	it("leaves the session's chat free while it waits, and is put away when done", async () => {
		await benAsks(TOUCH);
		await waiting(true);
		await as(owner, async (ctx) => {
			const { agent, main } = await agentIn(ctx);
			const chat = await ctx.get(AgentConversation, { session, conversation: main });
			const submit = withTicks(chat, "send")!;
			await submit.submit({ parts: ["Hi."], whenBusy: "steer", requestId: uuidv7() }, ctx);
			await until(
				withTicks(chat, "read")!.view,
				(view) => JSON.stringify(view).includes("Done."),
				within("the chat's answer", ctx),
			);
			const { rows } = await until(agent.subagents, (list) => list.rows.length === 1, within("its row", ctx));
			assert.match(JSON.stringify(rows), /Ben: Why three\?/);
			await answer(owner, false);
			await until(agent.subagents, (list) => list.rows.length === 0, within("it put away", ctx));
		});
	});
});
