import { Button, Input, TextArea } from "@earendil-works/elanor-react";
import { type Access, ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { DocumentKind } from "./contract.ts";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";
import { Prose } from "./prose.tsx";
import { documentText } from "./text.ts";
import { Comparison } from "./words.ts";

/** Writes the document's next version, saying which threads it would leave behind. */
export function Editor({ write }: { readonly write: Access<typeof DocumentKind.contract, "write"> }) {
	const { t, doc, set, textOf } = usePage();
	const [source, setSource] = useState<string | undefined>(undefined);
	const [saved, setSaved] = useState("");
	const [base] = useState(doc.latest);
	const [note, setNote] = useState("");
	const [isLeaving, setIsLeaving] = useState(false);
	const action = useAction(write);
	const { overlap } = action;
	const isChanged = source !== undefined && source !== saved;

	useEffect(() => {
		void overlap((ctx) => write.source({ version: base }, ctx)).then((result) => {
			if (result.kind !== "done") return;
			setSaved(result.value.markdown);
			setSource(result.value.markdown);
		});
	}, [write, base, overlap]);
	useEffect(() => {
		if (!isChanged) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		addEventListener("beforeunload", warn);
		return () => removeEventListener("beforeunload", warn);
	}, [isChanged]);

	const { latest } = doc;
	const now = textOf(latest);
	const draft = useDeferredValue(source ?? "");
	const text = useMemo(() => documentText(draft), [draft]);
	const leaving = useMemo(() => {
		if (now === undefined || !isChanged) return [];
		const comparison = new Comparison(now.text, text.text);
		return doc
			.threadsIn(latest)
			.filter(({ place }) => place.quote !== null && !comparison.carry(place).found)
			.map(({ place }) => (place.diagram ? t("theDiagram") : t("quoted", place.quote ?? "")));
	}, [doc, latest, now, text, isChanged, t]);

	const close = () => set({ isEditing: false });
	const save = async () => {
		if (source === undefined) return;
		const draftNow = { base: latest, markdown: source, ...(note.trim() && { note: note.trim() }) };
		const result = await action.run((ctx) => write.save(draftNow, ctx));
		if (result.kind === "done") set({ isEditing: false, version: result.value.version });
	};
	const newer = latest > base ? doc.versions.at(-1) : undefined;
	if (source === undefined) return <p className={styles.hint}>{action.error ?? t("loading")}</p>;
	return (
		<>
			<div className={styles.bar}>
				<strong>{t("editing", base)}</strong>
				<Input
					aria-label={t("whatChanged")}
					className={styles.note}
					maxLength={300}
					onValueChange={setNote}
					placeholder={t("whatChanged")}
					value={note}
				/>
				{isLeaving ? (
					<>
						<span>{t("leaveQuestion")}</span>
						<Button onClick={close} semantic="negative">
							{t("discard")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => setIsLeaving(false)}>
							{t("keepEditing")}
						</Button>
					</>
				) : (
					<>
						<Button disabled={!isChanged} onClick={save} pending={action.pending}>
							{t("saveAs", latest + 1)}
						</Button>
						<Button hierarchy="tertiary" onClick={() => (isChanged ? setIsLeaving(true) : close())}>
							{t("cancel")}
						</Button>
					</>
				)}
			</div>
			<ErrorLine text={action.error} />
			{newer && (
				<p className={styles.warning} role="alert">
					{t("savedMeanwhile", newer.author.kind === "agent" ? t("agent") : newer.author.name, newer.version)}
				</p>
			)}
			{leaving.length > 0 && <p className={styles.warning}>{t("staysBehind", latest, leaving.join(", "))}</p>}
			<div className={styles.panes}>
				<TextArea aria-label={t("markdown")} autoFocus monospace onValueChange={setSource} value={source} />
				<article aria-label={t("preview")} className={styles.text}>
					{text.blocks.map((block) => (
						<Prose block={block} key={block.start} />
					))}
				</article>
			</div>
		</>
	);
}
