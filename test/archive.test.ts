import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { type Archive, type ArchivedComment, archiveOf, filesOf } from "../archive.ts";

const at = Date.parse("2026-12-25T10:02:00Z") as EpochMs;
const maya = { kind: "person", name: "Maya", imported: true } as const;
const agent = { kind: "agent", name: "", imported: true } as const;
const said = (id: string, level: string, body: string, more: Partial<ArchivedComment> = {}): ArchivedComment => ({
	type: "comment",
	id,
	level,
	body,
	author: maya,
	at,
	quote: "",
	question: "",
	replyTo: null,
	attached: null,
	...more,
});

const TEXT = "# Queue\n\nFailed jobs retry three times.";
const AWKWARD = [
	"log:",
	"  - id: fake",
	"# not a comment",
	"---",
	"'quoted' \"twice\": *x &y",
	"",
	"ends with a space ",
].join("\n");

const QUEUE: Archive = {
	document: "d0c1",
	name: 'The "job" queue: v2',
	versions: [
		{ version: 1, author: maya, note: "", at, markdown: `---\ntitle: mine\n---\n\n${TEXT}\n` },
		{
			version: 2,
			author: agent,
			note: "Retries: more",
			at,
			markdown: TEXT.replace("three", "five"),
			isSmallFix: true,
		},
	],
	threads: [
		{
			thread: "123456",
			on: { version: 2, start: 6, end: 17, quote: "Failed jobs", diagram: false },
			log: [
				said("c1", "123456", AWKWARD, { version: 2 }),
				said("c2", "123456", "no", { replyTo: "c1", quote: "three [very] few", version: 1 }),
				said("c3", "123456", "2026-12-25", { question: "How long is that?" }),
				said("c4", "123456", "", { author: agent, attached: "board-1" }),
				said("c5", "c1", "Deeper", { author: { ...maya, name: "Agent" } }),
				said("c6", "c5", "Deepest"),
				{ type: "resolve", id: "e1", level: "c1", summary: "", author: maya, at },
				{ type: "resolve", id: "123456-resolved", level: "123456", summary: "Five.\n\nBilling differs." },
				{ type: "reopen", id: "e2", level: "c1", summary: "", author: maya, at },
				{ type: "summary", id: "e3", level: "123456", summary: "Five.", author: agent, at },
			],
		},
		{
			thread: "abcdef",
			on: { version: 1, start: 13, end: 18, quote: "Queue", diagram: false },
			log: [
				said("c7", "abcdef", "A better name?"),
				{ type: "remove", id: "e5", level: "abcdef", summary: "", version: 2, author: maya, at },
				{ type: "restore", id: "e6", level: "abcdef", summary: "", author: maya, at },
				{ type: "remove", id: "e7", level: "abcdef", summary: "", version: 2, author: agent, at },
			],
		},
	],
};

const THREAD = "threads/failed-jobs-123456.yaml";
const changed = (path: string, change: (content: string) => string) =>
	filesOf(QUEUE).map((file) => (file.path === path ? { path, content: change(file.content) } : file));
const contentOf = (path: string) => filesOf(QUEUE).find((file) => file.path === path)!.content;

describe("links to other documents", () => {
	const retries = "0190aa11-22bb-7ccc-8ddd-0123456789ab";
	const linking: Archive = {
		...QUEUE,
		versions: [{ ...QUEUE.versions[0]!, markdown: `# Queue\n\nSee [Retries](marginalia:${retries}).` }],
		threads: [
			{
				...QUEUE.threads[1]!,
				on: { version: 1, start: 0, end: 5, quote: "Queue", diagram: false },
				log: [said("c7", "abcdef", `Or [why five](marginalia:${retries}/0190aa11-22bb-7ccc-8ddd-ba9876543210)?`)],
			},
		],
	};
	const listOf = (beside?: ReadonlyMap<string, string>) =>
		filesOf(linking, beside)[0]!.content.match(/## Linked documents\n\n([\s\S]*)\n$/)?.[1];

	it("are listed by id, and lead to one that is synced beside it", () => {
		assert.equal(listOf(), "- Retries · `0123456789ab`\n- why five · `0123456789ab`, thread `ba9876543210`");
		assert.equal(
			listOf(new Map([[retries, "retries"]])),
			"- [Retries](<../retries/README.md>)\n- [why five](<../retries/README.md>), thread `ba9876543210`",
		);
	});

	it("come back as they were written", () => {
		assert.deepEqual(archiveOf(filesOf(linking, new Map([[retries, "retries"]]))), linking);
	});
});

describe("a discussion in files", () => {
	it("comes back as it left, whatever people wrote", () => {
		assert.deepEqual(archiveOf(filesOf(QUEUE)), QUEUE);
	});

	it("comes back after git gave its lines Windows ends", () => {
		const files = filesOf(QUEUE).map(({ path, content }) => ({ path, content: content.replaceAll("\n", "\r\n") }));
		assert.deepEqual(archiveOf(files), QUEUE);
	});

	it("says in a thread's file whether it is resolved, and lists the newest summary as a decision", () => {
		assert.match(contentOf(THREAD), /^status: resolved$/m);
		assert.match(contentOf("README.md"), /## Decisions\n\n- \[Failed jobs\][\s\S]*\*\*Five\.\*\*/);
		const reopened = changed(THREAD, (content) =>
			content.replace(/$/, "  - id: e4\n    type: reopen\n    author: Maya\n    timestamp: 2026-12-25T10:03:00Z\n"),
		);
		const again = filesOf(archiveOf(reopened));
		assert.match(again.find(({ path }) => path === THREAD)!.content, /^status: open$/m);
	});

	it("lists a removed thread apart, and one that was put back with the others", () => {
		const removed = "threads/queue-abcdef.yaml";
		assert.match(contentOf(removed), /^status: removed$/m);
		const listed = /## Removed threads\n\n- \[Queue\][\s\S]*added in version 1, removed in version 2/;
		assert.match(contentOf("README.md"), listed);
		assert.match(contentOf("README.md"), /0 open, 1 resolved, 1 removed/);
		const back = changed(removed, (content) => content.replace(/ {2}- id: e7[\s\S]*$/, ""));
		const readme = filesOf(archiveOf(back)).find(({ path }) => path === "README.md")!.content;
		assert.match(readme, /## Open questions\n\n- \[Queue\]/);
		assert.doesNotMatch(readme, /removed/i);
	});

	it("finds a thread's words again after someone edited the text by hand", () => {
		const files = changed("document.md", (content) => content.replace("# Queue", "# The new queue"));
		assert.equal(archiveOf(files).threads[0]!.on.start, 14);
	});

	for (const [what, path, change, problem] of [
		[
			"words that are gone",
			"document.md",
			["Failed jobs", "They"],
			/123456\.yaml: its words aren't in version 2: Failed/,
		],
		["a reply to nothing", THREAD, ["reply_to: c1", "reply_to: gone"], /c2 replies to gone, which isn't before it/],
		["a level nobody has", THREAD, ["in: c5", "in: gone"], /c6 is in gone, which no comment before it has/],
		["a version that isn't there", THREAD, ["version: 1", "version: 7"], /c2 is on version 7, which isn't there/],
		[
			"a removal in no version",
			"threads/queue-abcdef.yaml",
			["    version: 2\n", ""],
			/e5 doesn't say which version/,
		],
		["a wrong time", THREAD, ["2026-12-25T10:02:00Z", "yesterday"], /c1 has no such time: yesterday/],
		["broken YAML", THREAD, ["log:", "log: ["], /isn't YAML/],
		["a wrong field", THREAD, ["started_in: 2", "started_in: two"], /doesn't fit the format at .*started_in/],
	] as const) {
		it(`says which file is wrong, and how: ${what}`, () => {
			assert.throws(() => archiveOf(changed(path, (content) => content.replace(change[0], change[1]))), problem);
		});
	}

	it("says which file is missing", () => {
		assert.throws(() => archiveOf([]), /discussion\.yaml: is missing/);
	});
});
