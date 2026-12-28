import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	EpochMs,
	type Facet,
	type Host,
	int,
	json,
	method,
	nul,
	obj,
	oneOf,
	openStore,
	PersonId,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { DocumentId, DocumentKind } from "../contract.ts";
import { marginaliaPlugin } from "../plugin.ts";
import { DiscussionStore, serveStore } from "../store.ts";

// The tables of 0.2.0, copied: they must stay as that release wrote them.
const Id = str({ min: 1, max: 100 });
const OldAuthor = obj({ kind: oneOf("person", "agent"), name: str() });
const OldSummary = union([nul(), obj({ text: str(), waiting: bool() })]);
const OldComment = obj({
	comment: Id,
	thread: Id,
	level: Id,
	replyTo: union([Id, nul()]),
	author: OldAuthor,
	quote: str(),
	question: str(),
	body: str(),
	attached: union([ThingId, nul()]),
	asked: bool(),
	summary: OldSummary,
	at: EpochMs,
});
const OldVersions = marginaliaPlugin.table("versions", {
	version: 1,
	columns: {
		document: DocumentId,
		version: int(),
		author: json(OldAuthor, { version: 1 }),
		note: str(),
		at: EpochMs,
	},
	key: ["document", "version"],
});
const OldSources = marginaliaPlugin.table("sources", {
	version: 1,
	columns: { document: DocumentId, version: int(), markdown: str() },
	key: ["document", "version"],
});
const OldThreads = marginaliaPlugin.table("threads", {
	version: 1,
	columns: { document: DocumentId, thread: str(), summary: json(OldSummary, { version: 1 }) },
	key: ["document", "thread"],
});
const OldComments = marginaliaPlugin.table("comments", {
	version: 1,
	columns: { document: DocumentId, comment: str(), row: json(OldComment, { version: 1 }) },
	key: ["document", "comment"],
});
const OldAnswers = marginaliaPlugin.table("answers", {
	version: 1,
	columns: {
		document: DocumentId,
		answer: str(),
		person: PersonId,
		row: json(obj({ answer: Id, question: str(), body: union([str(), nul()]) }), { version: 1 }),
	},
	key: ["document", "answer"],
	indexes: { by_person: ["document", "person", "answer"] },
});

const OldStore = marginaliaPlugin.local("store", {
	version: 1,
	params: {},
	members: { fill: method(obj({ document: DocumentId }), nul()) },
});

const at = Date.parse("2026-12-14T09:12:00Z") as EpochMs;
const maya = { kind: "person", name: "Maya" } as const;
const person = ids.person("maya");
const answer = { answer: "a1", question: "Why?", body: "It was a guess." };
const COMMENT = "01900000-0000-7000-8000-000000000001";
const asked = {
	comment: COMMENT,
	thread: "t1",
	level: "t1",
	replyTo: null,
	author: maya,
	quote: "",
	question: "",
	body: "Three is few.",
	attached: null,
	asked: false,
	summary: null,
	at,
};

const oldServer = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const versions = self.table(OldVersions);
		const sources = self.table(OldSources);
		const threads = self.table(OldThreads);
		const comments = self.table(OldComments);
		const answers = self.table(OldAnswers);
		return {
			fill: ({ document }, ctx) =>
				self.tx(async (tx) => {
					tx.put(versions, { document, version: 1, author: maya, note: "", at });
					tx.put(sources, { document, version: 1, markdown: "Retry three times." });
					tx.put(threads, { document, thread: "t1", summary: { text: "Five.", waiting: false } });
					tx.put(comments, { document, comment: COMMENT, row: asked });
					tx.put(answers, { document, answer: answer.answer, person, row: answer });
					return null;
				}, ctx),
		};
	});
});

async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(JSON.stringify(error)),
	});
	try {
		await host.load([{ name: marginaliaPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("opens a discussion that 0.2.0 stored, and goes on from there", async () => {
	const folder = await mkdtemp(join(tmpdir(), "marginalia-store-"));
	const path = join(folder, "store.db");
	const document = ids.thing("queue", DocumentKind);
	try {
		await on(path, oldServer, async (host) => {
			await (await host.get(OldStore, {}, context)).fill({ document }, context);
		});
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await host.get(DiscussionStore, {}, context);
			const comments = async () => (await store.comments.ofDocument.page({ document }, 10, context)).items;
			assert.deepEqual((await store.versions.ofDocument.page({ document }, 10, context)).items, [
				{ version: 1, author: maya, note: "", at },
			]);
			assert.deepEqual(await comments(), [asked]);
			assert.deepEqual((await store.answers.ofPerson.page({ document, person }, 10, context)).items, [answer]);
			const ben = { kind: "person", name: "Ben" } as const;
			await store.reply({ document, author: ben, comment: { level: "t1", version: 1, body: "Is it?" } }, context);
			assert.deepEqual(
				(await comments()).map(({ body, version }) => [body, version]),
				[
					["Three is few.", undefined],
					["Is it?", 1],
				],
			);
			const { items: log } = await store.log.ofDocument.page({ document }, 10, context);
			assert.deepEqual(
				log.map(({ type, author }) => [type, author.name]),
				[["reopen", "Ben"]],
			);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
