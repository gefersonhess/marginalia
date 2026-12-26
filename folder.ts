import { invalid } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { type ArchiveFile, isArchiveIndex, threadIdOf } from "./archive.ts";

type Context = Parameters<ExecutionEnv["exists"]>[1];
type Outcome<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: { readonly message: string } };

const PARTS = ["versions", "threads"] as const;

/** Writes a discussion's files into `folder`, and nothing over a folder that holds something else. */
export async function writeFolder(
	env: ExecutionEnv,
	folder: string,
	files: readonly ArchiveFile[],
	context: Context,
): Promise<void> {
	const at = (...parts: readonly string[]) => joined(env, folder, parts, context);
	if (must(await env.exists(await at("README.md"), context))) {
		if (!isArchiveIndex(must(await env.readTextFile(await at("README.md"), context))))
			throw refused(`${folder} has a README.md that isn't a discussion's; choose a folder of its own`);
		const ours = new Set(files.map(({ path }) => threadIdOf(path)));
		const strange = (await namesIn(env, await at("threads"), context)).find(
			(name) => threadIdOf(`threads/${name}`) !== undefined && !ours.has(threadIdOf(`threads/${name}`)),
		);
		if (strange !== undefined)
			throw refused(`${folder} has a thread this document doesn't: threads/${strange}; choose another folder`);
	}
	for (const part of PARTS) must(await env.createDir(await at(part), { recursive: true }, context));
	for (const { path, content } of files) must(await env.writeFile(await at(...path.split("/")), content, context));
}

export async function readFolder(
	env: ExecutionEnv,
	folder: string,
	context: Context,
): Promise<{ readonly path: string; readonly content: string }[]> {
	const paths = [["README.md"], ["document.md"]];
	for (const part of PARTS) {
		const names = await namesIn(env, await joined(env, folder, [part], context), context);
		paths.push(...names.filter((name) => name.endsWith(".md")).map((name) => [part, name]));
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

async function namesIn(env: ExecutionEnv, folder: string, context: Context): Promise<readonly string[]> {
	if (!must(await env.exists(folder, context))) return [];
	return must(await env.listDir(folder, context)).map(({ name }) => name);
}

function must<T>(outcome: Outcome<T>): T {
	if (!outcome.ok) throw refused(outcome.error.message);
	return outcome.value;
}

const refused = (why: string) => invalid("args", `marginalia: ${why}`);
