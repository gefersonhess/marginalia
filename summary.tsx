import { Button, TextArea } from "@earendil-works/elanor-react";
import { TaskAltIcon } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";
import { Proposed } from "./proposed.tsx";

type Props = { readonly level: string; readonly title: string; readonly children?: ReactNode };

/** What a resolved level came to. `children`: how to open what it sums up. */
export function SummaryBox({ level, title, children }: Props) {
	const { t, doc, view, set, answers, comment, consult, write, waits, run } = usePage();
	const summary = doc.summary(level);
	if (summary === null) return null;
	const { text, waiting } = summary;
	const isEditing = view.summarizing === level;
	const editor = consult !== undefined && view.version === doc.latest ? write : undefined;
	const proposal = answers.find((answer) => answer.level === level);
	const edit = () => set({ summarizing: isEditing ? null : level });
	const ask = () => run(async (ctx) => consult?.requestSummary({ level }, ctx));
	return (
		<div className={styles.settled} data-summary={level}>
			<div className={styles.settledTitle}>
				<TaskAltIcon aria-hidden />
				<span>{title}</span>
			</div>
			{isEditing ? (
				<SummaryField level={level} text={text} />
			) : (
				<p className={styles.said}>
					{waits.has(level)
						? t("waitsForApproval")
						: waiting
							? t("summarizing", t("comments", doc.count(level)))
							: text || t("noSummary")}
				</p>
			)}
			<div className={styles.acts}>
				{children}
				{comment !== undefined && !isEditing && (
					<button className={styles.link} onClick={edit} type="button">
						{text ? t("editSummary") : t("writeSummary")}
					</button>
				)}
				{consult !== undefined && !isEditing && !waiting && !text && (
					<button className={styles.link} onClick={ask} type="button">
						{t("askSummary")}
					</button>
				)}
				{editor !== undefined && proposal === undefined && !isEditing && !waiting && text && (
					<button
						className={styles.link}
						onClick={() => run((ctx) => editor.proposeChange({ level }, ctx))}
						type="button"
					>
						{t("proposeChange")}
					</button>
				)}
			</div>
			{editor !== undefined && proposal !== undefined && <Proposed proposal={proposal} write={editor} />}
		</div>
	);
}

function SummaryField({ level, text }: { readonly level: string; readonly text: string }) {
	const { t, set, comment, run, isPending } = usePage();
	const [draft, setDraft] = useState(text);
	const save = () =>
		run(
			async (ctx) => comment?.resolve({ level, summary: draft }, ctx),
			() => set({ summarizing: null }),
		);
	return (
		<>
			<TextArea aria-label={t("summary")} autoFocus onValueChange={setDraft} rows={3} value={draft} />
			<div className={styles.acts}>
				<Button disabled={draft.trim() === ""} onClick={save} pending={isPending}>
					{t("saveSummary")}
				</Button>
				<Button hierarchy="tertiary" onClick={() => set({ summarizing: null })}>
					{t("cancel")}
				</Button>
			</div>
		</>
	);
}
