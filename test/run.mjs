// Runs the tests on a copy of the plugin laid out as Pi Roam installs it. Pi Roam 1.12 refuses its own contracts
// (`/v1/sessions`) to a plugin whose folder also holds Pi Roam, as this one's node_modules does.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const [pattern, ...options] = process.argv.slice(2);
const root = fileURLToPath(new URL("../", import.meta.url));
const { packages } = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const installed = Object.keys(packages).filter((path) => path && !packages[path].dev && !packages[path].peer);

const top = realpathSync(mkdtempSync(join(tmpdir(), "marginalia-")));
const plugin = join(top, "marginalia");
try {
	cpSync(root, plugin, { recursive: true, filter: (path) => !/\/(node_modules|\.git)$/.test(path) });
	for (const path of installed) cpSync(join(root, path), join(plugin, path), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(top, "node_modules"));
	const register = ["--import", "@earendil-works/pi-roam/v1/testing/register"];
	const flags = ["--disable-warning=ExperimentalWarning", ...register, "--test", "--test-timeout=120000", ...options];
	const { status } = spawnSync(process.execPath, [...flags, `test/${pattern}`], { cwd: plugin, stdio: "inherit" });
	process.exitCode = status ?? 1;
} finally {
	rmSync(top, { recursive: true, force: true });
}
