import { type Access, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { DocumentKind, Sync, SyncProblem } from "./contract.ts";
import styles from "./marginalia.module.css";
import { type Page, usePage } from "./page.ts";

const MINUTE = 60_000;
const UNITS = [
	["day", 24 * 60],
	["hour", 60],
	["minute", 1],
] as const;

type Props = {
	readonly sync: Sync;
	readonly write: Access<typeof DocumentKind.contract, "write"> | undefined;
};

/** Whether the copy in the repository is up to date, and why it isn't. */
export function SyncLine({ sync: { to, at, changes, problem }, write }: Props) {
	const { t } = usePage();
	const now = useMinute();
	const action = useAction(write);
	const sync = (overwrite: boolean) => write && action.run((ctx) => write.syncNow({ overwrite }, ctx));
	const text =
		action.error ??
		(problem !== null
			? problemText(problem, t)
			: changes > 0 || at === null
				? t("notSynced", changes)
				: t("syncedTo", to.branch === null ? to.folder : `${to.folder} (${to.branch})`, agoText(now - at)));
	return (
		<output className={problem === null ? styles.sync : styles.warning}>
			<span>{text}</span>
			{write !== undefined && (
				<button
					className={styles.link}
					disabled={action.pending}
					onClick={() => sync(problem?.why === "edited")}
					type="button"
				>
					{t(problem?.why === "edited" ? "overwrite" : "syncNow")}
				</button>
			)}
		</output>
	);
}

function problemText({ why, details }: SyncProblem, t: Page["t"]): string {
	switch (why) {
		case "unreachable":
			return t("syncUnreachable");
		case "edited":
			return t("syncEdited", details);
		case "taken":
			return t("syncTaken", details);
		case "checkedOut":
			return t("syncCheckedOut", details);
		case "push":
			return t("syncPush", details);
		case "failed":
			return t("syncFailed", details);
	}
}

function agoText(passed: number): string {
	const minutes = Math.max(0, Math.floor(passed / MINUTE));
	const [unit, size] = UNITS.find(([, length]) => minutes >= length) ?? UNITS[2];
	const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
	return format.format(-Math.floor(minutes / size), unit);
}

function useMinute(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), MINUTE);
		return () => clearInterval(timer);
	}, []);
	return now;
}
