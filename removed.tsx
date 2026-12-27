import { ExpandMoreIcon } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import styles from "./marginalia.module.css";
import { PageContext, usePage } from "./page.ts";
import { OpenCard } from "./thread.tsx";

/** The threads that left the text, for whoever wants to know how it came to say what it says. */
export function RemovedThreads() {
	const { t, doc, view, write, run, openThread, wordsOf } = usePage();
	const threads = doc.removed(view.version);
	if (threads.length === 0) return null;
	return (
		<section aria-label={t("removedThreads")} className={styles.removed}>
			<strong>{t("removedThreads")}</strong>
			{threads.map(({ id, removedIn }) => {
				const isOpen = view.open === id;
				const summary = doc.summary(id);
				return (
					<div key={id}>
						<div className={styles.settled} data-removed={id}>
							<div className={styles.settledTitle}>
								<span className={styles.cut}>{wordsOf(id)}</span>
							</div>
							<p className={styles.said}>{summary === null ? t("leftOpen") : summary.text || t("noSummary")}</p>
							<div className={styles.acts}>
								<small className={styles.hint}>{t("addedAndRemoved", doc.startedIn(id), removedIn)}</small>
								<button
									aria-expanded={isOpen}
									className={styles.fold}
									onClick={() => openThread(isOpen ? null : id)}
									type="button"
								>
									<ExpandMoreIcon aria-hidden />
									{t("comments", doc.count(id))}
								</button>
								{write !== undefined && (
									<button
										className={styles.link}
										onClick={() => run((ctx) => write.putBack({ thread: id }, ctx))}
										type="button"
									>
										{t("putBack")}
									</button>
								)}
							</div>
						</div>
						{isOpen && (
							<AsItWas thread={id}>
								<OpenCard thread={id} />
							</AsItWas>
						)}
					</div>
				);
			})}
		</section>
	);
}

/** Lets nobody add to a thread that was removed, also where an older version still shows it. */
export function AsItWas({ thread, children }: { readonly thread: string; readonly children: ReactNode }) {
	const page = usePage();
	if (page.doc.removedIn(thread) === undefined) return children;
	return <PageContext value={{ ...page, comment: undefined, consult: undefined }}>{children}</PageContext>;
}
