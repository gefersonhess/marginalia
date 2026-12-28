import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import type { Answer } from "./contract.ts";
import styles from "./marginalia.module.css";
import { usePage, type Write } from "./page.ts";
import { NewWords, useSource } from "./pending.tsx";
import { onlyPlace } from "./text.ts";

type Props = { readonly write: Write; readonly proposal: Answer };

/** What the agent proposes so that the text says what a resolved level came to. Its Editor changes it, adds it or drops it. */
export function Proposed({ write, proposal: { answer, body, change } }: Props) {
	const { t, doc, consult, waits } = usePage();
	const action = useAction(consult);
	const { source, error } = useSource(write, doc.latest);
	const range = source === undefined || change === undefined ? undefined : onlyPlace(source, change.before);
	const isStale = source !== undefined && change !== undefined && range === undefined;
	const discard = (
		<Button
			hierarchy="tertiary"
			onClick={() => action.run(async (ctx) => consult?.discard({ answer }, ctx))}
			pending={action.pending}
		>
			{t("discardChange")}
		</Button>
	);
	return (
		<section aria-label={t("proposedChange")} className={styles.private}>
			<strong>{t("proposedChange")}</strong>
			{change === undefined ? (
				<>
					<p className={styles.hint}>{body ?? t(waits.has(answer) ? "waitsForApproval" : "proposing")}</p>
					<ErrorLine text={action.error} />
					<div className={styles.acts}>{discard}</div>
				</>
			) : (
				<>
					<p className={styles.hint}>{t(isStale ? "staleChange" : "proposedToYou")}</p>
					<NewWords
						before={change.before}
						error={action.error ?? error}
						fix={range && { version: doc.latest, ...range, answer }}
						suggested={change.after}
						write={write}
					>
						{discard}
					</NewWords>
				</>
			)}
		</section>
	);
}
