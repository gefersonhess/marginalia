import { Button, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useWatch } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { fixed, placed } from "./fixes.ts";
import { useFieldInView } from "./focus.ts";
import styles from "./marginalia.module.css";
import { usePage, type Write } from "./page.ts";
import { review, touched } from "./review.ts";
import { documentText, sourceRange } from "./text.ts";
import type { Range } from "./words.ts";

/** The fixes that wait to go out together, for all Editors. */
export function PendingFixes({ write }: { readonly write: Write }) {
	const { t } = usePage();
	const fixes = useWatch(write.fixes)?.rows ?? [];
	const [isOpen, setIsOpen] = useState(false);
	if (fixes.length === 0) return null;
	return (
		<>
			<div className={styles.sync}>
				<span>{t("pendingFixes", fixes.length)}</span>
				<button aria-expanded={isOpen} className={styles.link} onClick={() => setIsOpen(!isOpen)} type="button">
					{t(isOpen ? "hideFixes" : "showFixes")}
				</button>
			</div>
			{isOpen && <FixList write={write} />}
		</>
	);
}

function FixList({ write }: { readonly write: Write }) {
	const { t, doc, set, wordsOf } = usePage();
	const { latest } = doc;
	const rows = useWatch(write.fixes)?.rows;
	const { source, error } = useSource(write, latest);
	const action = useAction(write);
	const fixes = rows ?? [];
	const { places, markdown, changed } = useMemo(() => {
		if (source === undefined || rows === undefined) return { places: [], markdown: undefined, changed: [] };
		const places = placed(rows, source, source);
		const markdown = fixed(source, places);
		return { places, markdown, changed: touched(review(doc, documentText(source), documentText(markdown))) };
	}, [source, rows, doc]);
	const publish = async () => {
		if (markdown === undefined) return;
		const next = { base: latest, markdown, isSmallFix: true, fixes: places.map(({ fix }) => fix.fix) };
		const result = await action.run((ctx) => write.publish(next, ctx));
		if (result.kind === "done") set({ version: result.value.version });
	};
	return (
		<section aria-label={t("pendingFixes", fixes.length)} className={styles.fixes}>
			<ul className={styles.rows}>
				{fixes.map(({ fix, author, before, after, isStale }) => (
					<li key={fix}>
						<div>
							<span>
								<del>{before}</del> <ins>{after || t("nothing")}</ins>
							</span>
							<small className={styles.hint}>{author.kind === "agent" ? t("agent") : author.name}</small>
							{isStale && <small>{t("staleFix")}</small>}
						</div>
						<button
							className={styles.link}
							onClick={() => action.run((ctx) => write.dropFix({ fix }, ctx))}
							type="button"
						>
							{t("takeOff")}
						</button>
					</li>
				))}
			</ul>
			{changed.length > 0 && (
				<p className={styles.warning}>{t("ratherRevision", changed.map(wordsOf).join(", "))}</p>
			)}
			<ErrorLine text={action.error ?? error} />
			<div className={styles.acts}>
				<Button disabled={places.length === 0} onClick={publish} pending={action.pending}>
					{t("publishFixes", latest + 1)}
				</Button>
			</div>
		</section>
	);
}

/** Takes new words for the ones the reader selected, as they are written in the Markdown. */
export function FixBox({ write, on }: { readonly write: Write; readonly on: Range }) {
	const { t, doc, set } = usePage();
	const [version] = useState(doc.latest);
	const { source, error } = useSource(write, version);
	const action = useAction(write);
	const [after, setAfter] = useState<string | undefined>(undefined);
	const field = useFieldInView();
	const range = useMemo(
		() => (source === undefined ? undefined : sourceRange(source, documentText(source), on)),
		[source, on],
	);
	const before = range && source?.slice(range.start, range.end);
	const text = after ?? before ?? "";
	const close = () => set({ fixing: null });
	const add = async () => {
		if (range === undefined) return;
		const result = await action.run((ctx) => write.addFix({ version, ...range, after: text }, ctx));
		if (result.kind === "done") close();
	};
	return (
		<section aria-label={t("fix")} className={styles.private}>
			<strong>{t("fixTitle")}</strong>
			<p className={styles.quote}>{before}</p>
			<TextArea aria-label={t("newWords")} onValueChange={setAfter} ref={field} rows={2} value={text} />
			<ErrorLine text={action.error ?? error} />
			<div className={styles.acts}>
				<Button disabled={before === undefined || text === before} onClick={add} pending={action.pending}>
					{t("addFix")}
				</Button>
				<Button hierarchy="tertiary" onClick={close}>
					{t("cancel")}
				</Button>
			</div>
		</section>
	);
}

function useSource(write: Write, version: number) {
	const [read, setRead] = useState<{ readonly version: number; readonly markdown: string } | undefined>(undefined);
	const { error, overlap } = useAction(write);
	useEffect(() => {
		void overlap((ctx) => write.source({ version }, ctx)).then((result) => {
			if (result.kind === "done") setRead(result.value);
		});
	}, [write, version, overlap]);
	return { source: read?.version === version ? read.markdown : undefined, error };
}
