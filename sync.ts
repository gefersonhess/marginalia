import {
	bool,
	type Ctx,
	EpochMs,
	epochNow,
	type FacetHost,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	reportError,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { DocumentId, type SyncProblem } from "./contract.ts";
import { FolderError, type Written, writeFolder } from "./folder.ts";
import { CheckedOutError, commitTo, push } from "./git.ts";
import { marginaliaPlugin } from "./plugin.ts";
import { DiscussionStore } from "./store.ts";

const QUIET = 10 * 60_000;
const CHECK_EVERY = 60_000;

/** Copies discussions to their repositories, one at a time: two may share the list of all discussions. */
export const Syncer = marginaliaPlugin.local("syncer", {
	version: 1,
	params: {},
	members: {
		sync: method(obj({ document: DocumentId, overwrite: bool() }), nul()),
		/** Syncs every document that has been quiet for ten minutes at `now`. */
		syncQuiet: method(obj({ now: EpochMs }), nul()),
	},
});

export function serveSyncer(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Syncer, (_params, self) => {
		const store = self.get(DiscussionStore, {});
		const things = self.get(Things, {});
		const machines = self.registry(MachineConnections);
		let last: Promise<unknown> = Promise.resolve();

		const syncNow = async (document: DocumentId, overwrite: boolean, ctx: Ctx<PiRoamPrincipal>) => {
			const sync = await store.syncOf({ document }, ctx);
			const name = await things.nameOf({ thing: document }, ctx);
			if (sync === null || name === null) return;
			const { workspace, target, written } = sync;
			const { repository, folder, branch, isPushed } = target;
			const { files, changes } = await store.files({ document, name }, ctx);
			let now: Written | undefined;
			const stopped = (problem: SyncProblem) =>
				store.syncFailed({ document, target, problem, ...(now === undefined ? {} : { written: [...now] }) }, ctx);
			try {
				const machine = await reached(() => reachMachine(things, machines.value, workspace, target.machine, ctx));
				if (machine === undefined) return void (await stopped({ why: "unreachable", details: "" }));
				const { env } = machine;
				const known = overwrite ? undefined : written;
				const write = (root: string) => writeFolder(env, `${root}/${folder}`, files, known, ctx);
				if (branch === null) {
					const isThere = await env.exists(repository, ctx);
					if (!isThere.ok || !isThere.value)
						return void (await stopped({ why: "failed", details: `${repository} isn't there` }));
					now = await write(repository);
				} else {
					now = await commitTo(env, repository, branch, `Sync the discussion "${name}"`, write, ctx);
					const refusal = isPushed ? await push(env, repository, branch, ctx) : undefined;
					if (refusal !== undefined) return void (await stopped({ why: "push", details: short(refusal) }));
				}
				await store.synced({ document, target, changes, written: [...now] }, ctx);
			} catch (error) {
				if (error instanceof CheckedOutError) await stopped({ why: "checkedOut", details: error.message });
				else if (error instanceof FolderError) await stopped({ why: error.why, details: short(error.details) });
				else throw error;
			}
		};
		const syncQuiet = async (now: EpochMs, ctx: Ctx<PiRoamPrincipal>) => {
			const before = (now - QUIET) as EpochMs;
			const due = await store.dueSyncs({ before }, ctx);
			for (const [i, document] of due.entries()) {
				await inTurn(document, false, ctx);
				const sync = (await store.syncs.ofDocument.page({ document }, 1, ctx)).items[0];
				const outcome = sync?.problem ? `stopped, ${sync.problem.why} ${sync.problem.details}` : "written";
				console.info(`${new Date().toISOString()} marginalia sync ${i + 1}/${due.length} ${document}: ${outcome}`);
			}
		};
		const inTurn = (document: DocumentId, overwrite: boolean, ctx: Ctx<PiRoamPrincipal>) => {
			const turn = last.then(() => syncNow(document, overwrite, ctx));
			last = turn.catch(() => {});
			return turn;
		};
		self.onLive(async (ctx) => {
			const timer = setInterval(() => {
				syncQuiet(epochNow(), ctx).catch((error) => reportError(error, ctx));
			}, CHECK_EVERY);
			timer.unref();
			await untilAborted(ctx).finally(() => clearInterval(timer));
		});
		return {
			sync: async ({ document, overwrite }, ctx) => {
				await inTurn(document, overwrite, ctx);
				return null;
			},
			syncQuiet: async ({ now }, ctx) => {
				await syncQuiet(now, ctx);
				return null;
			},
		};
	});
}

/** A machine that is off rejects. */
async function reached<T>(reach: () => Promise<T | undefined>): Promise<T | undefined> {
	try {
		return await reach();
	} catch {
		return undefined;
	}
}

const short = (text: string) => text.slice(0, 500);
