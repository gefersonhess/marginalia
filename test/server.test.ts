import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type ThingId,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { DocumentKind, type Fix } from "../contract.ts";
import { linkTo } from "../links.ts";
import { marginaliaPlugin } from "../plugin.ts";
import marginaliaServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EXAMPLE = join(ROOT, "examples/job-queue");
const FIRST = "# Queue\n\nFailed jobs are retried five times. Then a person looks at them.";
const LATER = FIRST.replace("five times", "with a growing delay");

type Person = Extract<PiRoamPrincipal, { readonly kind: "person" }>;

const NO_MACHINES = {
	name: "pi.environments",
	facet: defineFacet((host) => {
		host.serve(MachineConnections, {
			compose: () => ({ reach: async () => undefined, status: () => "unavailable" as const }),
		});
	}),
};

let k: KindServer<typeof DocumentKind>;
let ann: Person;
let ben: Person;
let document: ThingId;

beforeEach(async () => {
	k = await kindServer({ name: marginaliaPlugin.name, root: ROOT, server: marginaliaServer }, DocumentKind, context, [
		NO_MACHINES,
	]);
	ann = (await k.person("Ann")) as Person;
	ben = (await k.person("Ben")) as Person;
	document = await k.thingIn(k.pi, "Queue", { markdown: FIRST });
	await k.role(k.pi, document, { kind: "person", person: ben.person }, "participant");
});
afterEach(() => k.close());

type Holding = Parameters<typeof k.holding>[3];
type Ref = Parameters<Holding>[0];
type Ctx = Parameters<Holding>[1];
const as = (who: Person, run: Holding) => k.holding(who, k.pi, document, run);

const at = (quote: string, text = "Queue\nFailed jobs are retried five times. Then a person looks at them.") => {
	const start = text.indexOf(quote);
	return { start, end: start + quote.length };
};
const threadOn = (ref: Ref, quote: string, body: string, ctx: Ctx) =>
	ref.startThread!({ version: 1, ...at(quote), body }, ctx);
const commentsOf = async (ref: Ref, count: number, ctx: Ctx) =>
	(await until(ref.comments!, ({ rows }) => rows.length === count, within("the comments", ctx))).rows;
const logOf = async (ref: Ref, count: number, ctx: Ctx) =>
	(await until(ref.log!, ({ rows }) => rows.length === count, within("the log", ctx))).rows;
const placesOf = async (ref: Ref, count: number, ctx: Ctx) =>
	(await until(ref.places!, ({ rows }) => rows.length === count, within("the places", ctx))).rows;
const summaryOf = (ref: Ref, level: string) =>
	ref.threads!.value.rows.find(({ thread }) => thread === level)?.summary ??
	ref.comments!.value.rows.find(({ comment }) => comment === level)?.summary ??
	null;

describe("who may do what", () => {
	it("lets a Participant discuss but not change the text", async () => {
		await as(ben, async (ref) => {
			assert.notEqual(ref.reply, undefined);
			assert.equal(ref.publish, undefined);
			assert.equal(ref.fillAnswer, undefined);
			assert.equal(ref.syncNow, undefined);
		});
	});

	it("lets an Admin alone choose where a discussion is synced", async () => {
		await as(ann, async (ref) => {
			assert.notEqual(ref.syncNow, undefined);
			assert.equal(ref.syncTo, undefined);
		});
		await k.role(k.pi, document, { kind: "person", person: ann.person }, "admin");
		await as(ann, async (ref) => assert.notEqual(ref.syncTo, undefined));
	});

	it("lets a Viewer only read", async () => {
		await k.role(k.pi, document, { kind: "person", person: ben.person }, "viewer");
		await as(ben, async (ref, ctx) => {
			assert.equal((await ref.source!({}, ctx)).markdown, FIRST);
			assert.equal(ref.reply, undefined);
			assert.equal(ref.resolve, undefined);
		});
	});
});

describe("a discussion", () => {
	it("shows one person's thread and reply to another, on one level", async () => {
		await as(ann, async (annas, ctx) => {
			const { thread } = await threadOn(annas, " five times", "Why five?", ctx);
			await as(ben, async (bens) => {
				const [first] = await commentsOf(bens, 1, ctx);
				await bens.reply!({ level: thread, version: 1, replyTo: first!.comment, body: "It was enough." }, ctx);
			});
			const comments = await commentsOf(annas, 2, ctx);
			assert.deepEqual(
				comments.map(({ author, body, level }) => [author.name, body, level]),
				[
					["Ann", "Why five?", thread],
					["Ben", "It was enough.", thread],
				],
			);
			assert.equal(annas.places!.value.rows[0]!.quote, "five times");
		});
	});

	it("nests side threads as deep as people go", async () => {
		await as(ann, async (ref, ctx) => {
			let { thread: level } = await threadOn(ref, "five", "0", ctx);
			level = (await commentsOf(ref, 1, ctx))[0]!.comment;
			for (let depth = 1; depth <= 12; depth++)
				level = (await ref.reply!({ level, version: 1, body: String(depth) }, ctx)).comment;
			const comments = await commentsOf(ref, 13, ctx);
			assert.ok(comments.slice(1).every((comment, i) => comment.level === comments[i]!.comment));
			assert.equal(new Set(comments.map(({ thread }) => thread)).size, 1);
		});
	});

	it("resolves a side thread and its thread, and a reply inside opens both again", async () => {
		await as(ann, async (ref, ctx) => {
			const { thread } = await threadOn(ref, "five", "Why five?", ctx);
			const [first] = await commentsOf(ref, 1, ctx);
			await ref.reply!({ level: first!.comment, version: 1, body: "Aside" }, ctx);
			await ref.resolve!({ level: first!.comment, summary: "Aside settled." }, ctx);
			await ref.resolve!({ level: thread, summary: "Five it is." }, ctx);
			await until(ref.threads!, () => summaryOf(ref, thread)?.text === "Five it is.", within("resolved", ctx));
			assert.equal(summaryOf(ref, first!.comment)?.text, "Aside settled.");
			await ref.reply!({ level: first!.comment, version: 1, body: "One more thing" }, ctx);
			await until(ref.threads!, () => summaryOf(ref, thread) === null, within("the thread open", ctx));
			await until(ref.comments!, () => summaryOf(ref, first!.comment) === null, within("the side open", ctx));
		});
	});

	it("records who resolved and reopened each level, and when", async () => {
		const start = Date.now();
		await as(ann, async (annas, ctx) => {
			const { thread, comment: side } = await threadOn(annas, "five", "Why five?", ctx);
			await annas.reply!({ level: side, version: 1, body: "Aside" }, ctx);
			await annas.resolve!({ level: side, summary: "Aside settled." }, ctx);
			await as(ben, async (bens) => {
				await bens.resolve!({ level: thread }, ctx);
				await bens.resolve!({ level: thread, summary: "Five it is." }, ctx);
				await bens.reply!({ level: side, version: 1, body: "One more thing" }, ctx);
			});
			await annas.resolve!({ level: thread, summary: "Still five." }, ctx);
			await annas.reopen!({ level: thread }, ctx);
			const log = await logOf(annas, 7, ctx);
			assert.deepEqual(
				log.map(({ type, author, level, summary }) => [type, author.name, level, summary]),
				[
					["resolve", "Ann", side, "Aside settled."],
					["resolve", "Ben", thread, ""],
					["summary", "Ben", thread, "Five it is."],
					["reopen", "Ben", side, ""],
					["reopen", "Ben", thread, ""],
					["resolve", "Ann", thread, "Still five."],
					["reopen", "Ann", thread, ""],
				],
			);
			assert.ok(log.every((entry) => entry.thread === thread && entry.at >= start && entry.at <= Date.now()));
			const last = (await commentsOf(annas, 3, ctx)).at(-1)!;
			assert.ok(log[4]!.entry < last.comment && last.comment < log[5]!.entry, "ids tell what came first");
		});
	});

	it("records nothing when a level already is as asked, and keeps its summary", async () => {
		await as(ann, async (ref, ctx) => {
			const { thread } = await threadOn(ref, "five", "Why five?", ctx);
			await ref.reopen!({ level: thread }, ctx);
			await ref.resolve!({ level: thread, summary: "Five it is." }, ctx);
			await ref.resolve!({ level: thread }, ctx);
			await ref.reply!({ level: thread, version: 1, body: "Hm" }, ctx);
			assert.deepEqual(
				(await logOf(ref, 2, ctx)).map(({ type }) => type),
				["resolve", "reopen"],
			);
			await ref.resolve!({ level: thread, summary: "Five." }, ctx);
			await ref.resolve!({ level: thread }, ctx);
			await logOf(ref, 3, ctx);
			assert.equal(summaryOf(ref, thread)?.text, "Five.");
		});
	});

	it("takes a comment that only shows a thing", async () => {
		await as(ann, async (ref, ctx) => {
			await ref.startThread!({ version: 1, ...at("five"), attached: document }, ctx);
			const [row] = await commentsOf(ref, 1, ctx);
			assert.deepEqual([row!.body, row!.attached], ["", document]);
		});
	});

	it("refuses empty comments, empty selections and replies across threads", async () => {
		await as(ann, async (ref, ctx) => {
			await refused(threadOn(ref, "five", "  ", ctx), "invalid", "emptyComment");
			await refused(threadOn(ref, " ", "Hm", ctx), "invalid", "noWords");
			const { thread } = await threadOn(ref, "five", "One", ctx);
			await threadOn(ref, "person", "Two", ctx);
			const [, two] = await commentsOf(ref, 2, ctx);
			await refused(
				ref.reply!({ level: thread, version: 1, replyTo: two!.comment, body: "Hm" }, ctx),
				"invalid",
				"otherThread",
			);
			await refused(ref.reply!({ level: "nowhere", version: 1, body: "Hm" }, ctx), "invalid", "gone");
		});
	});
});

describe("versions", () => {
	it("keeps a thread where its words stayed, and says where changed words were", async () => {
		await as(ann, async (ref, ctx) => {
			const { thread: kept } = await threadOn(ref, "a person looks", "Who?", ctx);
			const { thread: changed } = await threadOn(ref, "five times", "Why five?", ctx);
			assert.deepEqual(await ref.publish!({ base: 1, markdown: LATER, note: "No limit" }, ctx), { version: 2 });
			const now = (await placesOf(ref, 4, ctx)).filter(({ version }) => version === 2);
			assert.equal(now.find(({ thread }) => thread === kept)!.quote, "a person looks");
			assert.equal(now.find(({ thread }) => thread === changed)!.quote, null);
			assert.equal((await ref.source!({ version: 1 }, ctx)).markdown, FIRST);
			assert.equal((await ref.source!({}, ctx)).markdown, LATER);
		});
	});

	it("brings a thread back when its words come back", async () => {
		await as(ann, async (ref, ctx) => {
			await threadOn(ref, "five times", "Why five?", ctx);
			await ref.publish!({ base: 1, markdown: LATER }, ctx);
			await ref.publish!({ base: 2, markdown: FIRST }, ctx);
			assert.deepEqual(
				(await placesOf(ref, 3, ctx)).map(({ quote }) => quote),
				["five times", null, "five times"],
			);
		});
	});

	it("follows a thread started on an old version into the newer ones", async () => {
		await as(ann, async (ref, ctx) => {
			await ref.publish!({ base: 1, markdown: `Intro.\n\n${LATER}` }, ctx);
			await threadOn(ref, "a person looks", "Who?", ctx);
			const [then, now] = await placesOf(ref, 2, ctx);
			assert.equal(now!.quote, "a person looks");
			assert.ok(now!.start > then!.start);
		});
	});

	it("records which version each comment's author was reading", async () => {
		await as(ann, async (ref, ctx) => {
			await ref.publish!({ base: 1, markdown: LATER }, ctx);
			const { thread } = await threadOn(ref, "a person looks", "Who?", ctx);
			await ref.reply!({ level: thread, version: 2, body: "Whoever is on call." }, ctx);
			assert.deepEqual(
				(await commentsOf(ref, 2, ctx)).map(({ version }) => version),
				[1, 2],
			);
			await refused(ref.reply!({ level: thread, version: 3, body: "Hm" }, ctx), "invalid", "gone");
		});
	});

	it("refuses to publish over a version the writer hasn't seen", async () => {
		await as(ann, async (ref, ctx) => {
			await ref.publish!({ base: 1, markdown: LATER }, ctx);
			await refused(ref.publish!({ base: 1, markdown: "Mine" }, ctx), "invalid", "newerVersion");
			assert.equal((await ref.source!({}, ctx)).markdown, LATER);
		});
	});
});

describe("a draft", () => {
	const NEXT = FIRST.replace("five", "six");
	beforeEach(() => k.role(k.pi, document, { kind: "person", person: ben.person }, "editor"));

	it("is its writer's alone, while the others see that they are editing", async () => {
		await as(ann, async (annas, ctx) => {
			await annas.saveDraft!({ base: 1, markdown: NEXT }, ctx);
			assert.deepEqual(await annas.draft!({}, ctx), { base: 1, markdown: NEXT });
			await as(ben, async (bens) => {
				const seen = await until(bens.drafters!, (rows) => rows.length === 1, within("the drafter", ctx));
				assert.deepEqual(seen, [{ name: "Ann", isYou: false }]);
				assert.equal(await bens.draft!({}, ctx), null);
			});
			const [mine] = await until(annas.drafters!, (rows) => rows.length === 1, within("the drafter", ctx));
			assert.equal(mine!.isYou, true);
			await annas.saveDraft!({ base: 1, markdown: FIRST }, ctx);
			assert.equal(await annas.draft!({}, ctx), null, "with nothing changed there is no draft");
		});
	});

	it("goes when it is published, and stays when something else is", async () => {
		await as(ann, async (ref, ctx) => {
			await ref.saveDraft!({ base: 1, markdown: NEXT }, ctx);
			await ref.publish!({ base: 1, markdown: LATER }, ctx);
			assert.deepEqual(await ref.draft!({}, ctx), { base: 1, markdown: NEXT });
			await ref.publish!({ base: 2, markdown: NEXT, isDraft: true }, ctx);
			assert.equal(await ref.draft!({}, ctx), null);
			await until(ref.drafters!, (rows) => rows.length === 0, within("no drafter", ctx));
		});
	});
});

describe("pending fixes", () => {
	const fixesOf = async (ref: Ref, isDone: (rows: readonly Fix[]) => boolean, ctx: Ctx) =>
		(await until(ref.fixes!, ({ rows }) => isDone(rows), within("the fixes", ctx))).rows;
	const fixFor = (words: string, after: string, version = 1) => {
		const start = FIRST.indexOf(words);
		return { version, start, end: start + words.length, after };
	};

	it("show only to Editors, who share the list", async () => {
		await as(ann, async (annas, ctx) => {
			await annas.addFix!(fixFor("Failed", "Broken"), ctx);
			await as(ben, async (bens) => assert.equal(bens.fixes, undefined));
			await k.role(k.pi, document, { kind: "person", person: ben.person }, "editor");
			await as(ben, async (bens) => {
				const [fix] = await fixesOf(bens, (rows) => rows.length === 1, ctx);
				assert.deepEqual([fix!.author.name, fix!.before, fix!.after], ["Ann", "Failed", "Broken"]);
				await bens.dropFix!({ fix: fix!.fix }, ctx);
			});
			await fixesOf(annas, (rows) => rows.length === 0, ctx);
		});
	});

	it("go out in one version that names who made them", async () => {
		await k.role(k.pi, document, { kind: "person", person: ben.person }, "editor");
		await as(ann, async (ref, ctx) => {
			await ref.addFix!(fixFor("Failed", "Broken"), ctx);
			await as(ben, (bens) => bens.addFix!(fixFor("looks", "peeks"), ctx));
			const fixes = await fixesOf(ref, (rows) => rows.length === 2, ctx);
			const markdown = FIRST.replace("Failed", "Broken").replace("looks", "peeks");
			await ref.publish!({ base: 1, markdown, isSmallFix: true, fixes: fixes.map(({ fix }) => fix) }, ctx);
			const { rows } = await until(ref.versions!, ({ rows }) => rows.length === 2, within("the version", ctx));
			assert.deepEqual([rows[1]!.isSmallFix, rows[1]!.note], [true, "Fixes by Ann, Ben"]);
			await fixesOf(ref, (left) => left.length === 0, ctx);
		});
	});

	it("follow their words into a new version, and go stale when those changed", async () => {
		await as(ann, async (ref, ctx) => {
			await ref.addFix!(fixFor("looks", "peeks"), ctx);
			await ref.addFix!(fixFor("five", "six"), ctx);
			const markdown = `Intro.\n\n${LATER}`;
			await ref.publish!({ base: 1, markdown }, ctx);
			const [kept, stale] = await fixesOf(ref, (rows) => rows[1]?.isStale === true, ctx);
			assert.equal(stale!.before, "five");
			assert.equal(kept!.isStale, false);
			assert.equal(markdown.slice(kept!.start, kept!.end), "looks");
		});
	});

	it("are refused when they change nothing, overlap another, or are on an old version", async () => {
		await as(ann, async (ref, ctx) => {
			await refused(ref.addFix!(fixFor("five", "five"), ctx), "invalid", "noFix");
			await ref.addFix!(fixFor("retried five", "tried six"), ctx);
			await refused(ref.addFix!(fixFor("five times", "often"), ctx), "invalid", "fixedAlready");
			await ref.publish!({ base: 1, markdown: LATER }, ctx);
			await refused(ref.addFix!(fixFor("looks", "peeks"), ctx), "invalid", "newerVersion");
		});
	});

	it("are not published once someone took one off the list", async () => {
		await as(ann, async (ref, ctx) => {
			await refused(ref.publish!({ base: 1, markdown: LATER, fixes: ["gone"] }, ctx), "invalid", "gone");
			assert.equal((await ref.source!({}, ctx)).version, 1);
		});
	});
});

describe("a removed thread", () => {
	it("stays as it was until someone puts it back, and the log says who did what", async () => {
		await as(ann, async (ref, ctx) => {
			const { thread } = await threadOn(ref, "five times", "Why five?", ctx);
			await ref.publish!({ base: 1, markdown: LATER, remove: [thread] }, ctx);
			const removedIn = (version: number | undefined) =>
				until(ref.threads!, ({ rows }) => rows[0]?.removedIn === version, within("the thread", ctx));
			await removedIn(2);
			await refused(ref.reply!({ level: thread, version: 1, body: "Hm" }, ctx), "invalid", "wasRemoved");
			await refused(ref.resolve!({ level: thread }, ctx), "invalid", "wasRemoved");
			await ref.putBack!({ thread }, ctx);
			await removedIn(undefined);
			await ref.reply!({ level: thread, version: 2, body: "Back" }, ctx);
			assert.deepEqual(
				(await logOf(ref, 2, ctx)).map(({ type, author, version }) => [type, author.name, version]),
				[
					["remove", "Ann", 2],
					["restore", "Ann", undefined],
				],
			);
		});
	});

	it("comes from a revision only", async () => {
		await as(ann, async (ref, ctx) => {
			const { thread } = await threadOn(ref, "five times", "Why five?", ctx);
			await assert.rejects(
				ref.publish!({ base: 1, markdown: LATER, isSmallFix: true, remove: [thread] }, ctx),
				/a small fix removes no threads/,
			);
		});
	});

	it("is still removed in a document made from its files", async () => {
		const files = await k.holding(ann, k.pi, document, async (ref, ctx) => {
			const { thread } = await threadOn(ref, "five times", "Why five?", ctx);
			await ref.publish!({ base: 1, markdown: LATER, remove: [thread] }, ctx);
			await ref.publish!({ base: 2, markdown: `${LATER}!`, isSmallFix: true }, ctx);
			return ref.files!({}, ctx);
		});
		const back = await k.thingIn(k.pi, "Again", { files });
		await k.holding(ann, k.pi, back, async (ref, ctx) => {
			const { rows } = await until(ref.threads!, ({ rows }) => rows.length === 1, within("the thread", ctx));
			assert.equal(rows[0]!.removedIn, 2);
			const versions = await until(ref.versions!, ({ rows }) => rows.length === 3, within("the versions", ctx));
			assert.deepEqual(
				versions.rows.map(({ isSmallFix }) => isSmallFix),
				[undefined, undefined, true],
			);
		});
	});
});

describe("a saved discussion", () => {
	it("is made from its files, the example's here, and says the same again", async () => {
		const files = readdirSync(EXAMPLE, { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => join(entry.parentPath, entry.name))
			.map((path) => ({ path: relative(EXAMPLE, path), content: readFileSync(path, "utf8") }));
		const back = await k.thingIn(k.pi, "Durable job queue", { files });
		await k.holding(ann, k.pi, back, async (ref, ctx) => {
			const again = await ref.files!({}, ctx);
			const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : 1);
			const isKept = ({ path }: { path: string }) => path.startsWith("threads/");
			assert.deepEqual(again.filter(isKept).sort(byPath), files.filter(isKept).sort(byPath));
			assert.deepEqual(again.map(({ path }) => path).sort(), files.map(({ path }) => path).sort());
		});
	});

	it("is refused whole when a file is broken", async () => {
		await assert.rejects(
			k.thingIn(k.pi, "Broken", { files: [{ path: "README.md", content: "# Hello" }] }),
			/discussion\.yaml: is missing/,
		);
	});
});

describe("asking the agent", () => {
	it("takes back the wait for a reply where no agent can be asked, and keeps the comment", async () => {
		await as(ann, async (ref, ctx) => {
			const { comment } = await threadOn(ref, "five", "Agent, why five?", ctx);
			await refused(ref.callAgent!({ comment }, ctx), "invalid", "noSession");
			const [row] = await commentsOf(ref, 1, ctx);
			assert.deepEqual([row!.body, row!.asked], ["Agent, why five?", false]);
		});
	});

	it("is refused where the document lives in no session, leaving no question behind", async () => {
		await as(ann, async (ref, ctx) => {
			await refused(ref.ask!({ question: "Why?", version: 1 }, ctx), "invalid", "noSession");
			assert.deepEqual(ref.answers!.value.rows, []);
			const { thread } = await threadOn(ref, "five", "Why five?", ctx);
			await ref.resolve!({ level: thread }, ctx);
			await refused(ref.requestSummary!({ level: thread }, ctx), "invalid", "noSession");
			await until(ref.threads!, () => summaryOf(ref, thread)?.waiting === false, within("no wait", ctx));
			await refused(ref.proposeChange!({ level: thread }, ctx), "invalid", "noSession");
			assert.deepEqual(ref.answers!.value.rows, []);
		});
	});
});

describe("links to a document", () => {
	const toQueue = (words = "the queue") => linkTo(words, { document, thread: null });
	const linked = (who: Person) =>
		as(who, async (ref, ctx) => {
			found = await ref.linkedFrom!({}, ctx);
		}).then(() =>
			found.map(({ name, thread, before, words, after }) => [name, thread !== null, before + words + after]),
		);
	let found: Awaited<ReturnType<NonNullable<Ref["linkedFrom"]>>> = [];

	it("are listed with the words around them, from texts and comments", async () => {
		const alerts = await k.thingIn(k.pi, "Alerts", { markdown: `# Alerts\n\nBuilt on ${toQueue()}, mostly.` });
		await k.holding(ann, k.pi, alerts, async (ref, ctx) => {
			const start = "Alerts\n".length;
			await ref.startThread!({ version: 1, start, end: start + 5, body: `Like ${toQueue("Queue")}?` }, ctx);
		});
		assert.deepEqual(await linked(ann), [
			["Alerts", false, "Built on the queue, mostly."],
			["Alerts", true, "Like Queue?"],
		]);
	});

	it("follow the newest text, and leave with their document's text", async () => {
		const alerts = await k.thingIn(k.pi, "Alerts", { markdown: `On ${toQueue()}.` });
		await k.holding(ann, k.pi, alerts, async (ref, ctx) => {
			await ref.publish!({ base: 1, markdown: `Now on ${toQueue()}.` }, ctx);
			assert.deepEqual(await linked(ann), [["Alerts", false, "Now on the queue."]]);
			await ref.publish!({ base: 2, markdown: "Alone." }, ctx);
			assert.deepEqual(await linked(ann), []);
		});
	});

	it("don't show from a document the reader may not open", async () => {
		const secret = await k.thingIn(k.pi, "Secret", { markdown: `Hidden plan for ${toQueue()}.` });
		await k.role(k.pi, secret, { kind: "person", person: ben.person }, "none");
		assert.equal((await linked(ann)).length, 1);
		assert.deepEqual(await linked(ben), []);
		await k.role(k.pi, secret, { kind: "person", person: ben.person }, "viewer");
		assert.equal((await linked(ben)).length, 1);
	});

	it("come back with an import", async () => {
		const alerts = await k.thingIn(k.pi, "Alerts", { markdown: `On ${toQueue()}.` });
		let files: { path: string; content: string }[] = [];
		await k.holding(ann, k.pi, alerts, async (ref, ctx) => {
			await ref.startThread!({ version: 1, start: 0, end: 2, body: `See ${toQueue()}` }, ctx);
			files = [...(await ref.files!({}, ctx))];
		});
		assert.match(files[0]!.content, /## Linked documents\n\n- the queue · `\w+`\n$/);
		await k.thingIn(k.pi, "Copy", { files });
		assert.deepEqual((await linked(ann)).filter(([name]) => name === "Copy").length, 2);
	});
});

it("names who made a document", async () => {
	const made = await k.host.root(
		async (ctx) => {
			const pi = await ctx.get(Workspace, { workspace: k.pi });
			await until(pi.state, () => pi.makeThing !== undefined, within("a make", ctx));
			return (await pi.makeThing!({ kind: DocumentKind.name, name: "Mine", input: {} }, ctx)).thing;
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, made, async (ref, ctx) => {
		const { rows } = await until(ref.versions!, ({ rows }) => rows.length === 1, within("the version", ctx));
		assert.deepEqual(rows[0]!.author, { kind: "person", name: "Ann" });
	});
});
