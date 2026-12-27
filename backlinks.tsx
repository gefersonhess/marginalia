import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import type { Backlink } from "./contract.ts";
import { DocLink } from "./doc-link.tsx";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";

/** The documents and threads that link here, asked for each time this comes into view. */
export function LinkedFrom() {
	const { t, read } = usePage();
	const { overlap } = useAction(read);
	const [links, setLinks] = useState<readonly Backlink[]>([]);
	const section = useRef<HTMLElement>(null);
	useEffect(() => {
		if (section.current === null || read === undefined) return;
		const watch = new IntersectionObserver(([entry]) => {
			if (!entry?.isIntersecting) return;
			void overlap((ctx) => read.linkedFrom({}, ctx)).then((result) => {
				if (result.kind === "done") setLinks(result.value);
			});
		});
		watch.observe(section.current);
		return () => watch.disconnect();
	}, [read, overlap]);
	const byDocument = [...Map.groupBy(links, ({ document }) => document)];
	return (
		<section
			aria-label={t("linkedFrom")}
			className={byDocument.length === 0 ? styles.unlinked : styles.removed}
			ref={section}
		>
			{byDocument.length > 0 && <strong>{t("linkedFrom")}</strong>}
			{byDocument.map(([document, found]) => (
				<div className={styles.settled} key={document}>
					<DocLink to={{ document, thread: null }}>
						<strong>{found[0]!.name}</strong>
					</DocLink>
					{found.map(({ thread, before, words, after }, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the same words can link here twice
						<p className={styles.said} key={i}>
							{before}
							<DocLink to={{ document, thread }}>
								<mark>{words}</mark>
							</DocLink>
							{after} {thread !== null && <small className={styles.hint}>{t("inComment")}</small>}
						</p>
					))}
				</div>
			))}
		</section>
	);
}
