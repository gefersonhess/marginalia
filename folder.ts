import { createHash } from "node:crypto";
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { ArchiveError, type ArchiveFile, isGenerated, type Listed, listed, listOfAll, threadIdOf } from "./archive.ts";

type Outcome<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: { readonly message: string } };

/** The files a sync wrote, to tell later whether someone changed them. */
export type Written = readonly { readonly path: string; readonly hash: string }[];

/** Why nothing was written. `edited`: `details` is a file changed by hand. `taken`: the folder holds something else. */
export class FolderError extends Error {
	readonly why: "edited" | "taken" | "failed";
	readonly details: string;
	constructor(why: FolderError["why"], details: string, message = details) {
		super(message);
		this.why = why;
		this.details = details;
	}
}

const PARTS = ["versions", "threads"] as const;
const INDEX = "README.md";

/**
 * Writes a discussion's files into `folder`, and the list of all discussions beside it. `written`: what the last sync
 * wrote there; a file that is neither that nor the new one stops it. Without it, only a folder that holds something else
 * does.
 */
export async function writeFolder(
	env: ExecutionEnv,
	folder: string,
	files: readonly ArchiveFile[],
	written: Written | undefined,
	context: Context,
): Promise<Written> {
	const at = (...parts: readonly string[]) => joined(env, folder, parts, context);
	const readme = await textIn(env, await at(INDEX), context);
	if (readme !== undefined && !isGenerated(readme))
		throw new FolderError(
			"taken",
			INDEX,
			`${folder} has a README.md that isn't a discussion's; choose another folder`,
		);
	const ours = new Set(files.map(({ path }) => threadIdOf(path)));
	const strange = (await namesIn(env, await at("threads"), context)).find((name) => {
		const id = threadIdOf(`threads/${name}`);
		return id !== undefined && !ours.has(id);
	});
	if (strange !== undefined)
		throw new FolderError(
			"taken",
			`threads/${strange}`,
			`${folder} has a thread this document doesn't: threads/${strange}; choose another folder`,
		);

	const known = new Map(written?.map(({ path, hash }) => [path, hash]));
	const changed: ArchiveFile[] = [];
	for (const file of files) {
		const now = await textIn(env, await at(...file.path.split("/")), context);
		if (now === file.content) continue;
		if (now !== undefined && written !== undefined && known.get(file.path) !== hashOf(now))
			throw new FolderError("edited", file.path);
		changed.push(file);
	}
	for (const part of ["", ...PARTS]) must(await env.createDir(await at(part), { recursive: true }, context));
	for (const { path, content } of changed) must(await env.writeFile(await at(...path.split("/")), content, context));
	await writeList(env, await at(".."), context);
	return files.map(({ path, content }) => ({ path, hash: hashOf(content) }));
}

/** Lists the discussions in `folder` in its README.md, unless that is someone's own, or `folder` is a whole project. */
async function writeList(env: ExecutionEnv, folder: string, context: Context): Promise<void> {
	const at = (...parts: readonly string[]) => joined(env, folder, parts, context);
	const isProject =
		must(await env.exists(await at(".git"), context)) || (await at()) === (await joined(env, env.cwd, [], context));
	const now = await textIn(env, await at(INDEX), context);
	if (isProject || (now !== undefined && !isGenerated(now))) return;
	const all: Listed[] = [];
	const entries = must(await env.listDir(await at(), context)).filter(({ kind }) => kind !== "file");
	for (const name of entries.map((entry) => entry.name).sort()) {
		if (!must(await env.exists(await at(name, "discussion.yaml"), context))) continue;
		try {
			all.push(listed(name, await readFolder(env, await at(name), context)));
		} catch (error) {
			if (!(error instanceof ArchiveError)) throw error;
			all.push({ folder: name, name, open: undefined });
		}
	}
	const list = listOfAll(all);
	if (list !== now) must(await env.writeFile(await at(INDEX), list, context));
}

export async function readFolder(
	env: ExecutionEnv,
	folder: string,
	context: Context,
): Promise<{ readonly path: string; readonly content: string }[]> {
	const paths = [["discussion.yaml"], ["document.md"]];
	for (const [part, end] of [
		["versions", ".md"],
		["threads", ".yaml"],
	] as const) {
		const names = await namesIn(env, await joined(env, folder, [part], context), context);
		paths.push(...names.filter((name) => name.endsWith(end)).map((name) => [part, name]));
	}
	return Promise.all(
		paths.map(async (parts) => ({
			path: parts.join("/"),
			content: must(await env.readTextFile(await joined(env, folder, parts, context), context)),
		})),
	);
}

async function joined(env: ExecutionEnv, folder: string, parts: readonly string[], context: Context): Promise<string> {
	return must(await env.joinPath([must(await env.absolutePath(folder, context)), ...parts], context));
}

/** Git may have given the file Windows line ends. */
async function textIn(env: ExecutionEnv, path: string, context: Context): Promise<string | undefined> {
	if (!must(await env.exists(path, context))) return undefined;
	return must(await env.readTextFile(path, context)).replaceAll("\r\n", "\n");
}

async function namesIn(env: ExecutionEnv, folder: string, context: Context): Promise<readonly string[]> {
	if (!must(await env.exists(folder, context))) return [];
	return must(await env.listDir(folder, context)).map(({ name }) => name);
}

export function must<T>(outcome: Outcome<T>): T {
	if (!outcome.ok) throw new FolderError("failed", outcome.error.message);
	return outcome.value;
}

const hashOf = (content: string) => createHash("sha256").update(content).digest("hex");
