import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	type PiRoamPrincipal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, refused, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type DocumentId, DocumentKind, type Sync, type SyncTarget } from "../contract.ts";
import { Syncer } from "../sync.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FOLDER = "docs/discussions/job-queue";
const TEXT = "# Queue\n\nFailed jobs retry three times.";
const ELEVEN_MINUTES = 11 * 60_000;

let t: TestServer;
let machine: MachineId;
let pi: WorkspaceId;
let ann: PiRoamPrincipal;
let top: string;
let repository: string;
let document: DocumentId;

const git = (...args: readonly string[]) => execFileSync("git", args, { cwd: repository, encoding: "utf8" }).trim();
const inFolder = (path: string) => join(repository, FOLDER, path);
const root = <T>(run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(run, context);

before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	await root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		machine = (await until(one.thing, (id) => id !== "", within("this device", ctx))) as MachineId;
		pi = await (await ctx.get(Things, {})).pi({}, ctx);
	});
	ann = await owner(t, context);
});
after(() => t?.close(context));
beforeEach(async () => {
	top = await realpath(await mkdtemp(join(tmpdir(), "marginalia-sync-")));
	repository = join(top, "repository");
	execFileSync("git", ["init", "--quiet", "--initial-branch=main", repository]);
	await writeFile(join(repository, "code.txt"), "code\n");
	git("add", ".");
	git("-c", "user.name=Ann", "-c", "user.email=ann@localhost", "commit", "--quiet", "-m", "Code");
	document = await root(async (ctx) => {
		const by = { kind: "plugin", plugin: ids.plugin("gefersonhess.marginalia") } as const;
		const made = { workspace: pi, name: "Job queue", input: { markdown: TEXT }, by };
		return (await makeThing(await ctx.get(Things, {}), DocumentKind, made, ctx)).thing;
	});
});

type Held = Reference<typeof DocumentKind.contract>;
const asOwner = <T>(run: (ref: Held, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	t.host.root(
		async (ctx) => {
			const ref = await ctx.get(DocumentKind.contract, { workspace: pi, thing: document });
			await until(ref.state, () => ref.syncTo !== undefined, within("the document", ctx));
			return run(ref, ctx);
		},
		context,
		{ principal: ann },
	);
const target = (more: Partial<SyncTarget> = {}): SyncTarget => ({
	machine,
	repository,
	folder: FOLDER,
	branch: null,
	isPushed: false,
	...more,
});
const synced = (ref: Held, ctx: Ctx<PiRoamPrincipal>, is: (sync: Sync) => boolean = (sync) => sync.changes === 0) =>
	until(ref.sync!, (sync) => sync !== null && is(sync), within("the sync", ctx));
const stopped = async (ref: Held, ctx: Ctx<PiRoamPrincipal>) =>
	(await synced(ref, ctx, ({ problem }) => problem !== null))!.problem;
const comment = (ref: Held, ctx: Ctx<PiRoamPrincipal>, body = "Three is few.") =>
	ref.startThread!({ version: 1, start: 6, end: 17, body }, ctx);

afterEach(() => rm(top, { recursive: true, force: true }));

describe("syncing to a folder", () => {
	it("leads from one discussion to another that is synced beside it", async () => {
		const retries = await root(async (ctx) => {
			const by = { kind: "plugin", plugin: ids.plugin("gefersonhess.marginalia") } as const;
			const markdown = `From [the queue](marginalia:${document}).`;
			const made = { workspace: pi, name: "Retries", input: { markdown }, by };
			return (await makeThing(await ctx.get(Things, {}), DocumentKind, made, ctx)).thing;
		});
		await asOwner(async (ref, ctx) => {
			await ref.syncTo!({ target: target() }, ctx);
			const other = await ctx.get(DocumentKind.contract, { workspace: pi, thing: retries });
			await until(other.state, () => other.syncTo !== undefined, within("the other document", ctx));
			await other.syncTo!({ target: target({ folder: "docs/discussions/retries" }) }, ctx);
			await other.syncNow!({}, ctx);
			await synced(other, ctx);
			const readme = await readFile(join(repository, "docs/discussions/retries/README.md"), "utf8");
			assert.match(readme, /## Linked documents\n\n- \[the queue\]\(<\.\.\/job-queue\/README\.md>\)\n$/);
		});
	});

	it("writes the files of a discussion and the list of all, and counts what is new since", async () => {
		await asOwner(async (ref, ctx) => {
			await comment(ref, ctx);
			await ref.syncTo!({ target: target() }, ctx);
			await ref.syncNow!({}, ctx);
			assert.notEqual((await synced(ref, ctx))!.at, null);
			assert.equal(await readFile(inFolder("document.md"), "utf8"), `${TEXT}\n`);
			assert.match(await readFile(inFolder("README.md"), "utf8"), /## Open questions\n\n- \[Failed jobs\]/);
			const list = await readFile(join(repository, "docs/discussions/README.md"), "utf8");
			assert.match(list, /\[Job queue\]\(<job-queue\/README\.md>\) · 1 open question\n {2}- Failed jobs/);

			await comment(ref, ctx, "Too few.");
			await ref.publish!({ base: 1, markdown: `${TEXT} Then a person looks.` }, ctx);
			await synced(ref, ctx, ({ changes }) => changes === 2);
			await ref.syncNow!({}, ctx);
			await synced(ref, ctx);
			assert.equal(await readFile(inFolder("versions/1.md"), "utf8"), `${TEXT}\n`);
			assert.equal(git("log", "--oneline").split("\n").length, 1, "committing is left to people");
		});
	});

	it("stops at a file edited by hand, and writes over it only when asked", async () => {
		await asOwner(async (ref, ctx) => {
			await ref.syncTo!({ target: target() }, ctx);
			await ref.syncNow!({}, ctx);
			await synced(ref, ctx);
			await writeFile(inFolder("document.md"), "Mine\n");
			await comment(ref, ctx);
			await ref.syncNow!({}, ctx);
			assert.deepEqual(await stopped(ref, ctx), { why: "edited", details: "document.md" });
			assert.equal(await readFile(inFolder("document.md"), "utf8"), "Mine\n");
			assert.equal(
				existsSync(inFolder("threads")) && (await readFile(inFolder("README.md"), "utf8")).includes("1 open"),
				false,
			);
			await ref.syncNow!({ overwrite: true }, ctx);
			await synced(ref, ctx, ({ problem }) => problem === null);
			assert.equal(await readFile(inFolder("document.md"), "utf8"), `${TEXT}\n`);
		});
	});

	it("takes Windows line ends that git made for its own", async () => {
		await asOwner(async (ref, ctx) => {
			await ref.syncTo!({ target: target() }, ctx);
			await ref.syncNow!({}, ctx);
			await synced(ref, ctx);
			await writeFile(inFolder("document.md"), `${TEXT}\n`.replaceAll("\n", "\r\n"));
			await ref.publish!({ base: 1, markdown: "New" }, ctx);
			await ref.syncNow!({}, ctx);
			assert.equal(
				(await synced(ref, ctx, ({ changes, problem }) => changes === 0 || problem !== null))!.problem,
				null,
			);
		});
	});

	it("never writes into a folder that holds something else", async () => {
		await asOwner(async (ref, ctx) => {
			execFileSync("mkdir", ["-p", inFolder("")]);
			await writeFile(inFolder("README.md"), "# Mine\n");
			await ref.syncTo!({ target: target() }, ctx);
			await ref.syncNow!({ overwrite: true }, ctx);
			assert.deepEqual(await stopped(ref, ctx), { why: "taken", details: "README.md" });
			assert.equal(existsSync(inFolder("document.md")), false);
		});
	});

	it("goes by itself after ten quiet minutes, and tries again only what passes by itself", async () => {
		const quiet = (ms: number) =>
			root(async (ctx) => (await ctx.get(Syncer, {})).syncQuiet({ now: (epochNow() + ms) as EpochMs }, ctx));
		await asOwner(async (ref, ctx) => {
			await ref.syncTo!({ target: target() }, ctx);
			await quiet(9 * 60_000);
			assert.equal(existsSync(inFolder("")), false);
			await quiet(ELEVEN_MINUTES);
			await synced(ref, ctx);
			assert.equal(existsSync(inFolder("document.md")), true);
			await writeFile(inFolder("document.md"), "Mine\n");
			await comment(ref, ctx);
			await quiet(ELEVEN_MINUTES);
			await stopped(ref, ctx);
			await writeFile(inFolder("document.md"), `${TEXT}\n`);
			await quiet(ELEVEN_MINUTES);
			assert.equal((await synced(ref, ctx, () => true))!.changes, 1, "it waits for a person");
		});
	});

	it("refuses a folder outside the repository, and stops for good when told to", async () => {
		await asOwner(async (ref, ctx) => {
			for (const folder of ["../elsewhere/x", "/etc/x", "docs", "docs/.git", "docs/../.git/x", ".git/hooks"])
				await refused(ref.syncTo!({ target: target({ folder }) }, ctx), "invalid", "badFolder");
			await refused(ref.syncTo!({ target: target({ branch: "--force" }) }, ctx), "invalid", "badBranch");
			await ref.syncTo!({ target: target() }, ctx);
			await synced(ref, ctx, () => true);
			await ref.syncTo!({ target: null }, ctx);
			await until(ref.sync!, (sync) => sync === null, within("no sync", ctx));
		});
	});
});

describe("syncing to a branch", () => {
	it("commits there without touching the working copy, and only when something changed", async () => {
		await asOwner(async (ref, ctx) => {
			await writeFile(join(repository, "code.txt"), "being edited\n");
			git("add", "code.txt");
			const status = git("status", "--porcelain");
			await ref.syncTo!({ target: target({ branch: "discussions" }) }, ctx);
			await ref.syncNow!({}, ctx);
			await synced(ref, ctx);
			assert.equal(git("show", `discussions:${FOLDER}/document.md`), TEXT);
			assert.equal(git("status", "--porcelain"), status);
			assert.equal(existsSync(inFolder("")), false);
			await ref.syncNow!({}, ctx);
			assert.equal(git("rev-list", "--count", "discussions"), "1");
			await comment(ref, ctx);
			await ref.syncNow!({}, ctx);
			await synced(ref, ctx);
			assert.equal(
				git("log", "-1", "--format=%an: %s", "discussions"),
				'Marginalia: Sync the discussion "Job queue"',
			);
			assert.equal(git("rev-list", "--count", "discussions"), "2");
		});
	});

	it("pushes when an Admin turned it on, and says when it can't", async () => {
		const remote = join(top, "remote.git");
		execFileSync("git", ["init", "--quiet", "--bare", remote]);
		git("remote", "add", "origin", remote);
		const pushed = () => execFileSync("git", ["rev-parse", "discussions"], { cwd: remote, encoding: "utf8" }).trim();
		await asOwner(async (ref, ctx) => {
			await ref.syncTo!({ target: target({ branch: "discussions", isPushed: true }) }, ctx);
			await ref.syncNow!({}, ctx);
			await synced(ref, ctx);
			assert.equal(pushed(), git("rev-parse", "discussions"));
			await rename(remote, `${remote}.away`);
			await comment(ref, ctx);
			await ref.syncNow!({}, ctx);
			assert.equal((await stopped(ref, ctx))!.why, "push");
			await comment(ref, ctx, "And more.");
			await rename(`${remote}.away`, remote);
			await ref.syncNow!({}, ctx);
			await synced(ref, ctx, ({ changes, problem }) => changes === 0 && problem === null);
			assert.equal(pushed(), git("rev-parse", "discussions"));
		});
	});

	it("leaves a branch alone that a working copy has checked out", async () => {
		await asOwner(async (ref, ctx) => {
			await ref.syncTo!({ target: target({ branch: "main" }) }, ctx);
			await ref.syncNow!({}, ctx);
			assert.deepEqual(await stopped(ref, ctx), { why: "checkedOut", details: "main" });
			assert.equal(git("rev-list", "--count", "main"), "1");
		});
	});
});
