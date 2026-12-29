import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	owner,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type Backlink, type DocumentId, DocumentKind, type LogEntry } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TEXT = "Failed jobs are retried five times.";
const TOOL = "tools.gefersonhess__marginalia__document__";

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const call = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const done = fauxAssistantMessage([fauxText("Done.")]);

/** Runs `code` as the agent's script and answers what the script returned. */
async function script(code: string) {
	h.respond([call(code), done]);
	assert.equal((await h.ask("Go on.", context)).status, "done");
	const { text } = h.results().at(-1)!;
	return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

type Held = Reference<typeof DocumentKind.contract>;

async function asOwner(document: DocumentId, run: (ref: Held, ctx: Ctx<PiRoamPrincipal>) => Promise<void>) {
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(DocumentKind.contract, { workspace: h.workspace, thing: document });
			await until(ref.state, () => ref.reply !== undefined, within("the document", ctx));
			await run(ref, ctx);
		},
		context,
		{ principal },
	);
}

const made = async () =>
	(await script(`return await ${TOOL}make({ name: "Queue", markdown: ${JSON.stringify(TEXT)} });`))
		.document as DocumentId;

describe("the session's agent", () => {
	it("makes a document, comments on words, reads the threads and publishes a version", async () => {
		const document = await made();
		const { threads, version } = await script(`
			const document = "${document}";
			const { thread } = await ${TOOL}comment({ document, quote: "five times", body: "Why five?" });
			await ${TOOL}reply({ document, level: thread, version: 1, body: "Because." });
			const { version } = await ${TOOL}publish({ document, base: 1, markdown: "Now: ${TEXT}", note: "Now" });
			return { ...(await ${TOOL}threads({ document })), version };`);
		assert.equal(version, 2);
		assert.deepEqual(
			threads[0].comments.map(({ body, author }: { body: string; author: { kind: string } }) => [body, author.kind]),
			[
				["Why five?", "agent"],
				["Because.", "agent"],
			],
		);
		assert.deepEqual(
			threads[0].places.map(({ quote }: { quote: string }) => quote),
			["five times", "five times"],
		);
	});

	it("answers a person's question for them alone, and they post it", async () => {
		const document = await made();
		await asOwner(document, async (ref, ctx) => {
			const { answer } = await ref.ask!({ question: "Why five?", version: 1, quote: "five times" }, ctx);
			await script(
				`return await ${TOOL}answer({ document: "${document}", answer: "${answer}", body: "To give up in time." });`,
			);
			const { rows } = await until(ref.answers!, ({ rows }) => rows[0]?.body != null, within("the answer", ctx));
			assert.deepEqual(rows, [{ answer, question: "Why five?", body: "To give up in time." }]);
			await ref.startThread!({ version: 1, start: 0, end: 11, answer }, ctx);
			const comments = await until(ref.comments!, ({ rows }) => rows.length === 1, within("the post", ctx));
			assert.deepEqual(
				[comments.rows[0]!.question, comments.rows[0]!.body, comments.rows[0]!.author.kind],
				["Why five?", "To give up in time.", "person"],
			);
			await until(ref.answers!, ({ rows }) => rows.length === 0, within("no answer left", ctx));
		});
	});

	it("reads a person's draft only while their question about it waits", async () => {
		const document = await made();
		await asOwner(document, async (ref, ctx) => {
			await ref.saveDraft!({ base: 1, markdown: "Mine." }, ctx);
			const { answer } = await ref.ask!({ question: "Does it hold?", version: 1, isOnDraft: true }, ctx);
			const read = () => script(`return await ${TOOL}draft({ document: "${document}", answer: "${answer}" });`);
			assert.deepEqual(await read(), { draft: { base: 1, markdown: "Mine." } });
			await script(`return await ${TOOL}answer({ document: "${document}", answer: "${answer}", body: "Yes." });`);
			assert.deepEqual(await read(), { draft: null });
		});
	});

	it("replies in the thread for everyone, with a thing it made", async () => {
		const document = await made();
		await asOwner(document, async (ref, ctx) => {
			const { thread, comment } = await ref.startThread!({ version: 1, start: 0, end: 11, body: "Draw it?" }, ctx);
			await ref.callAgent!({ comment }, ctx);
			await until(ref.comments!, ({ rows }) => rows[0]?.asked === true, within("the wait", ctx));
			await script(`
				const { document: drawing } = await ${TOOL}make({ name: "Drawing", markdown: "Here" });
				return await ${TOOL}reply({ document: "${document}", level: "${thread}", version: 1, replyTo: "${comment}", body: "Here.", attached: drawing });`);
			const { rows } = await until(ref.comments!, ({ rows }) => rows.length === 2, within("the reply", ctx));
			assert.deepEqual([rows[1]!.author.kind, rows[1]!.replyTo, rows[1]!.level], ["agent", comment, thread]);
			assert.ok(rows[1]!.attached !== null && rows[1]!.attached !== document);
		});
	});

	it("starts a document from a thread, and lists what links back", async () => {
		const document = await made();
		await asOwner(document, async (ref, ctx) => {
			const { thread } = await ref.startThread!({ version: 1, start: 0, end: 11, body: "Its own document?" }, ctx);
			const { links } = await script(`
				const { document: retries } = await ${TOOL}make({ name: "Retries", markdown: "From [Queue](marginalia:${document}/${thread})." });
				await ${TOOL}reply({ document: "${document}", level: "${thread}", version: 1, body: \`Started [Retries](marginalia:\${retries}).\` });
				return await ${TOOL}backlinks({ document: "${document}" });`);
			assert.deepEqual(
				links.map(({ name, thread, before, words, after }: Backlink) => [name, thread, before, words, after]),
				[["Retries", null, "From ", "Queue", "."]],
			);
		});
	});

	it("writes the summary of a resolved thread", async () => {
		const document = await made();
		await asOwner(document, async (ref, ctx) => {
			const { thread } = await ref.startThread!({ version: 1, start: 0, end: 11, body: "Which jobs?" }, ctx);
			await ref.resolve!({ level: thread }, ctx);
			await ref.requestSummary!({ level: thread }, ctx);
			await until(ref.threads!, ({ rows }) => rows[0]?.summary?.waiting === true, within("the wait", ctx));
			await script(
				`return await ${TOOL}summarize({ document: "${document}", level: "${thread}", summary: "All jobs." });`,
			);
			const { rows } = await until(
				ref.threads!,
				({ rows }) => rows[0]?.summary?.waiting === false,
				within("the summary", ctx),
			);
			assert.deepEqual(rows[0]!.summary, { text: "All jobs.", waiting: false });
			const { threads } = await script(`return await ${TOOL}threads({ document: "${document}" });`);
			assert.deepEqual(
				threads[0].log.map(({ type, author, summary }: LogEntry) => [type, author.kind, summary]),
				[
					["resolve", "person", ""],
					["summary", "agent", "All jobs."],
				],
			);
			await ref.reopen!({ level: thread }, ctx);
			await refused(ref.requestSummary!({ level: thread }, ctx), "invalid", "gone");
		});
	});

	it("proposes new words for what a resolved thread settled, to the Editor who asked, who adds them", async () => {
		const document = await made();
		await asOwner(document, async (ref, ctx) => {
			const { thread } = await ref.startThread!({ version: 1, start: 0, end: 11, body: "Which jobs?" }, ctx);
			await refused(ref.proposeChange!({ level: thread }, ctx), "invalid", "gone");
			await ref.resolve!({ level: thread, summary: "All jobs." }, ctx);
			const { answer } = await ref.proposeChange!({ level: thread }, ctx);
			const propose = (before: string, after: string) =>
				script(`
					const change = ${JSON.stringify({ document, answer, before, after })};
					try { return { said: await ${TOOL}propose(change) }; } catch (error) { return { refused: error.message }; }`);
			assert.match((await propose("e", "E")).refused, /exactly once/);
			assert.match((await propose("Every job", "All jobs")).refused, /exactly once/);
			assert.match((await propose("Failed jobs", "Failed jobs")).refused, /changes nothing/);
			assert.deepEqual(await propose("Failed jobs", "All failed jobs"), { said: {} });
			const { rows } = await until(ref.answers!, ({ rows }) => rows[0]?.change != null, within("the change", ctx));
			assert.deepEqual(rows[0]!.change, { before: "Failed jobs", after: "All failed jobs" });
			assert.equal(rows[0]!.level, thread);
			assert.equal((await ref.source!({}, ctx)).markdown, TEXT);

			await ref.addFix!({ version: 1, start: 0, end: 11, after: "All failed jobs", answer }, ctx);
			const fixes = await until(ref.fixes!, ({ rows }) => rows.length === 1, within("the fix", ctx));
			assert.deepEqual(
				[fixes.rows[0]!.before, fixes.rows[0]!.after, fixes.rows[0]!.author.kind],
				["Failed jobs", "All failed jobs", "person"],
			);
			await until(ref.answers!, ({ rows }) => rows.length === 0, within("no proposal left", ctx));
		});
	});

	it("proposes nothing for a thread that was reopened meanwhile", async () => {
		const document = await made();
		await asOwner(document, async (ref, ctx) => {
			const { thread } = await ref.startThread!({ version: 1, start: 0, end: 11, body: "Which jobs?" }, ctx);
			await ref.resolve!({ level: thread, summary: "All jobs." }, ctx);
			const { answer } = await ref.proposeChange!({ level: thread }, ctx);
			await ref.reply!({ level: thread, version: 1, body: "Wait, not all." }, ctx);
			await until(ref.answers!, ({ rows }) => rows.length === 0, within("no proposal left", ctx));
			const change = JSON.stringify({ document, answer, before: "Failed jobs", after: "All failed jobs" });
			const { refused } = await script(`
				try { return await ${TOOL}propose(${change}); } catch (error) { return { refused: error.message }; }`);
			assert.match(refused, /is not in this document/);
		});
	});
});
