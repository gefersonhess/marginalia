import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type DocumentId, DocumentKind } from "../contract.ts";
import { shortId } from "../text.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TOOL = "tools.gefersonhess__marginalia__document__";

let t: TestServer;
let h: TestHarness;
let repo: string;

before(async () => {
	repo = await realpath(await mkdtemp(join(tmpdir(), "marginalia-repo-")));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const machine = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		return ids.thing(await until(one.thing, (id) => id !== "", within("this device", ctx)), ThisDevice);
	}, context);
	const environments = join(ROOT, "../node_modules/@earendil-works/pi-roam/plugins/environments");
	const location = { machine, folder: ids.folder(repo) };
	h = await testHarness(t, { plugins: [ROOT, environments], location }, context);
});
after(async () => {
	await h?.close(context);
	await t?.close(context);
	await rm(repo, { recursive: true, force: true });
});

/** The text of the last result of a script the agent runs. */
async function ran(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	await h.ask("Go on.", context);
	return h.results().at(-1)!.text;
}
const script = async (code: string) => {
	const text = await ran(code);
	assert.ok(text.includes("{"), text);
	return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
};

async function asOwner<T>(
	document: DocumentId,
	run: (ref: Reference<typeof DocumentKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const principal = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(DocumentKind.contract, { workspace: h.workspace, thing: document });
			await until(ref.state, () => ref.reply !== undefined, within("the document", ctx));
			return run(ref, ctx);
		},
		context,
		{ principal },
	);
}

async function contents(folder: string): Promise<Record<string, string>> {
	const names = await readdir(join(repo, folder), { recursive: true, withFileTypes: true });
	const files = names.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
	const read = files
		.sort()
		.map(async (path) => [path.slice(join(repo, folder).length + 1), await readFile(path, "utf8")]);
	return Object.fromEntries(await Promise.all(read));
}

it("saves a discussion in a folder and brings it back whole, to go on from there", async () => {
	const text = "# Queue\n\nFailed jobs retry three times. Then a person looks.";
	const { document } = await script(
		`return await ${TOOL}make({ name: "Job queue", markdown: ${JSON.stringify(text)} });`,
	);
	const thread = await asOwner(document, async (ref, ctx) => {
		const made = await ref.startThread!({ version: 1, start: 18, end: 35, body: "Three is few." }, ctx);
		const { comment } = await ref.reply!({ level: made.comment, version: 1, body: "Not for billing." }, ctx);
		await ref.reply!({ level: comment, version: 1, body: "Why not?" }, ctx);
		await ref.reply!(
			{ level: made.thread, version: 1, replyTo: made.comment, quote: "few", body: "Five then." },
			ctx,
		);
		await ref.resolve!({ level: made.comment, summary: "Billing stays at two." }, ctx);
		await ref.publish!({ base: 1, markdown: text.replace("three times", "with a delay"), note: "Delay" }, ctx);
		await ref.resolve!({ level: made.thread, summary: "A growing delay." }, ctx);
		return made.thread;
	});

	await script(`return await ${TOOL}export({ document: "${document}", folder: "docs/queue" });`);
	const saved = await contents("docs/queue");
	const file = Object.keys(saved).find((path) => path.startsWith("threads/"))!;
	assert.deepEqual(Object.keys(saved), ["README.md", "discussion.yaml", "document.md", file, "versions/1.md"]);
	assert.ok(file.endsWith(`-${shortId(thread)}.yaml`));
	assert.match(saved["README.md"]!, /\*\*A growing delay\.\*\*/);

	const back = (await script(`return await ${TOOL}import({ folder: "docs/queue" });`)).document as DocumentId;
	assert.notEqual(back, document);
	await script(`return await ${TOOL}export({ document: "${back}", folder: "docs/again" });`);
	const again = await contents("docs/again");
	assert.equal(again[file], saved[file]);
	assert.equal(again["versions/1.md"], saved["versions/1.md"]);
	const list = await readFile(join(repo, "docs/README.md"), "utf8");
	assert.match(list, /\[Job queue\]\(<again\/README\.md>\)[\s\S]*\[Job queue\]\(<queue\/README\.md>\)/);

	await asOwner(back, async (ref, ctx) => {
		const { rows } = await until(ref.comments!, ({ rows }) => rows.length === 4, within("the comments", ctx));
		assert.ok(rows.every(({ author }) => author.imported));
		const places = await until(ref.places!, ({ rows }) => rows.length === 2, within("the places", ctx));
		assert.deepEqual(
			places.rows.map(({ quote }) => quote === null),
			[false, true],
		);
		await ref.reply!({ level: rows[0]!.comment, version: 2, body: "Still two?" }, ctx);
		const after = await until(ref.comments!, ({ rows }) => rows.length === 5, within("the reply", ctx));
		assert.equal(after.rows.at(-1)!.body, "Still two?");
		assert.equal(after.rows.at(-1)!.author.imported, undefined);
	});
	await script(`return await ${TOOL}export({ document: "${back}", folder: "docs/queue" });`);
	const updated = await contents("docs/queue");
	assert.deepEqual(Object.keys(updated), Object.keys(saved));
	assert.match(updated[file]!, /Still two\?/);

	const refusal = await ran(`return await ${TOOL}export({ document: "${document}", folder: "docs/other" })
		&& await ${TOOL}make({ name: "Another", markdown: "Other text" })
			.then(({ document }) => ${TOOL}comment({ document, quote: "Other", body: "Hm" })
				.then(() => ${TOOL}export({ document, folder: "docs/other" })));`);
	assert.match(refusal, /has a thread this document doesn't/);
});

it("never writes over a folder that holds something else, and says what is wrong with a file", async () => {
	await mkdir(join(repo, "project"));
	await writeFile(join(repo, "project/README.md"), "# My project\n");
	const { document } = await script(`return await ${TOOL}make({ name: "Queue", markdown: "Text" });`);
	const refusal = await ran(`return await ${TOOL}export({ document: "${document}", folder: "project" });`);
	assert.match(refusal, /has a README\.md that isn't a discussion's/);
	assert.deepEqual(await contents("project"), { "README.md": "# My project\n" });
	assert.match(await ran(`return await ${TOOL}import({ folder: "project" });`), /discussion\.yaml/);
});
