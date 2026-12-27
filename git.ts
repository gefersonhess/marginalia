import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { FolderError, must } from "./folder.ts";

const PUSH_LIMIT = 60;
const NAME = "Marginalia";
const EMAIL = "marginalia@localhost";
const IDENTITY = {
	GIT_AUTHOR_NAME: NAME,
	GIT_AUTHOR_EMAIL: EMAIL,
	GIT_COMMITTER_NAME: NAME,
	GIT_COMMITTER_EMAIL: EMAIL,
	GIT_TERMINAL_PROMPT: "0",
};

type Ran = { readonly isDone: boolean; readonly output: string; readonly errors: string };
type Variables = Readonly<Record<string, string>>;

async function run(
	env: ExecutionEnv,
	cwd: string,
	args: readonly string[],
	variables: Variables,
	context: Context,
	timeout?: number,
): Promise<Ran> {
	let output = "";
	let errors = "";
	const ran = await env.exec(
		["git", "-c", "core.autocrlf=false", ...args],
		{
			cwd,
			env: { ...IDENTITY, ...variables },
			...(timeout === undefined ? {} : { timeout }),
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout") output += text;
				else errors += text;
			},
		},
		context,
	);
	return { isDone: must(ran).exitCode === 0, output: output.trim(), errors: errors.trim() };
}

/** `checkedOut`: a commit would leave that working copy behind its branch. */
export class CheckedOutError extends Error {}

/**
 * Commits what `write` changes in a copy of `branch` to it, without touching the repository's working copy. A branch
 * that isn't there yet starts empty, or from the remote's.
 */
export async function commitTo<T>(
	env: ExecutionEnv,
	repository: string,
	branch: string,
	message: string,
	write: (root: string) => Promise<T>,
	context: Context,
): Promise<T> {
	const ref = `refs/heads/${branch}`;
	const temporary = must(await env.createTempDir("marginalia-", context));
	const root = must(await env.joinPath([temporary, "tree"], context));
	const index = must(await env.joinPath([temporary, "index"], context));
	const inRepository = (...args: readonly string[]) => run(env, repository, args, {}, context);
	const done = async (ran: Promise<Ran>) => {
		const { isDone, output, errors } = await ran;
		if (!isDone) throw new FolderError("failed", errors || output);
		return output;
	};
	try {
		must(await env.createDir(root, { recursive: true }, context));
		const git = await done(inRepository("rev-parse", "--absolute-git-dir"));
		await done(inRepository("check-ref-format", ref));
		if ((await done(inRepository("worktree", "list", "--porcelain"))).split("\n").includes(`branch ${ref}`))
			throw new CheckedOutError(branch);
		const inCopy = (...args: readonly string[]) =>
			done(run(env, root, args, { GIT_DIR: git, GIT_WORK_TREE: root, GIT_INDEX_FILE: index }, context));

		const commitOf = async (name: string) =>
			(await inRepository("rev-parse", "--verify", "--quiet", `${name}^{commit}`)).output;
		const local = await commitOf(ref);
		const parent = local || (await commitOf(`refs/remotes/origin/${branch}`));
		if (parent !== "") {
			await inCopy("read-tree", parent);
			await inCopy("checkout-index", "--all", "--force");
		}
		const result = await write(root);
		await inCopy("add", "--all", "--force", ".");
		const tree = await inCopy("write-tree");
		const isChanged = parent === "" || tree !== (await done(inRepository("rev-parse", `${parent}^{tree}`)));
		const commit = isChanged
			? await inCopy("commit-tree", tree, ...(parent === "" ? [] : ["-p", parent]), "-m", message)
			: parent;
		if (commit !== local) await done(inRepository("update-ref", ref, commit, local));
		return result;
	} finally {
		must(await env.remove(temporary, { recursive: true, force: true }, context));
	}
}

/** Pushes `branch`, never over someone else's commits. Answers what git said when it couldn't. */
export async function push(
	env: ExecutionEnv,
	repository: string,
	branch: string,
	context: Context,
): Promise<string | undefined> {
	const ref = `refs/heads/${branch}`;
	const { isDone, errors } = await run(env, repository, ["push", "origin", `${ref}:${ref}`], {}, context, PUSH_LIMIT);
	return isDone ? undefined : errors;
}
