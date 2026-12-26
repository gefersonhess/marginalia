import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { type Archive, type ArchivedComment, archiveOf, filesOf } from "../archive.ts";

const at = Date.parse("2026-12-25T10:02:00Z") as EpochMs;
const maya = { kind: "person", name: "Maya", imported: true } as const;
const agent = { kind: "agent", name: "", imported: true } as const;
const said = (comment: string, level: string, body: string, more: Partial<ArchivedComment> = {}): ArchivedComment => ({
	comment,
	level,
	body,
	author: maya,
	at,
	quote: "",
	question: "",
	replyTo: null,
	attached: null,
	summary: null,
	...more,
});

const TEXT = "# Queue\n\nFailed jobs retry three times.";
const AWKWARD = [
	"### Omar · 2026-12-25 10:05 UTC · `fake`",
	"## Side thread `fake` · open",
	"→ Side thread `fake`, 1 comment, open.",
	"---",
	"> a quote",
	"\\### Omar · 2026-12-25 10:05 UTC · `fake`",
	"```mermaid",
	'flowchart LR\n  A["1"] --> B["2"]',
	"```",
].join("\n");

const QUEUE: Archive = {
	name: 'The "job" queue',
	versions: [
		{ version: 1, author: maya, note: "", at, markdown: `---\ntitle: mine\n---\n\n${TEXT}\n` },
		{ version: 2, author: agent, note: "Retries: more", at, markdown: TEXT.replace("three", "five") },
	],
	threads: [
		{
			thread: "t1",
			on: { version: 2, start: 6, end: 17, quote: "Failed jobs", diagram: false },
			summary: { text: "Five.\n\nBilling differs.", waiting: false },
			comments: [
				said("c1", "t1", AWKWARD, { summary: { text: "", waiting: false } }),
				said("c2", "t1", "↳ Reply to `c1`", { replyTo: "c1", quote: "three [very] few" }),
				said("c3", "t1", "Three hours.", { author: maya, question: "How long is that?" }),
				said("c4", "t1", "", { author: agent, attached: "board-1" }),
				said("c5", "c1", "Deeper"),
				said("c6", "c5", "Deepest", { summary: null }),
			],
		},
	],
};

const changed = (path: string, change: (content: string) => string) =>
	filesOf(QUEUE).map((file) => (file.path === path ? { path, content: change(file.content) } : file));
const THREAD = "threads/failed-jobs-t1.md";

describe("a discussion in files", () => {
	it("comes back as it left, whatever people wrote", () => {
		const { threads, ...back } = archiveOf(filesOf(QUEUE));
		const { threads: sent, ...rest } = QUEUE;
		assert.deepEqual(back, rest);
		const byId = (a: ArchivedComment, b: ArchivedComment) => a.comment.localeCompare(b.comment);
		assert.deepEqual(
			threads.map((thread) => ({ ...thread, comments: [...thread.comments].sort(byId) })),
			sent,
		);
	});

	it("comes back after git gave its lines Windows ends", () => {
		const files = filesOf(QUEUE).map(({ path, content }) => ({ path, content: content.replaceAll("\n", "\r\n") }));
		assert.deepEqual(archiveOf(files), archiveOf(filesOf(QUEUE)));
	});

	it("keeps the main thread in one piece, a side thread's summary where it starts", () => {
		const file = filesOf(QUEUE).find(({ path }) => path === THREAD)!.content;
		const order = [
			"> **Summary:** Five.",
			"`c1`",
			"→ Side thread `c1`, 2 comments, resolved.",
			"`c4`",
			"## Side thread `c1`",
		];
		const places = order.map((text) =>
			file.lastIndexOf(text === "`c1`" ? "Maya · 2026-12-25 10:02 UTC · `c1`" : text),
		);
		assert.ok(
			places.every((place, i) => place > (places[i - 1] ?? -1)),
			file,
		);
	});

	it("finds a thread's words again after someone edited the text by hand", () => {
		const files = changed("document.md", (content) => content.replace("# Queue", "# The new queue"));
		assert.equal(archiveOf(files).threads[0]!.on.start, 14);
	});

	it("says which file is wrong, and how", () => {
		assert.throws(() => archiveOf([]), /README\.md: is missing/);
		assert.throws(
			() => archiveOf(changed("document.md", (content) => content.replace("Failed jobs", "They"))),
			/threads\/failed-jobs-t1\.md: its words aren't in version 2: Failed jobs/,
		);
		assert.throws(
			() => archiveOf(changed(THREAD, (content) => content.replace("↳ Reply to `c1`", "↳ Reply to `gone`"))),
			/c2 replies to gone, which is missing/,
		);
	});
});
