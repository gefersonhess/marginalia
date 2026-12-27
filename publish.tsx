import { Button, Checkbox, Input, Radio, SelectionControlAndLabel } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useWatch } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { AskBox } from "./ask.tsx";
import { fixed, placed } from "./fixes.ts";
import styles from "./marginalia.module.css";
import { usePage, type Write } from "./page.ts";
import { type Reviewed, review, touched } from "./review.ts";
import { documentText } from "./text.ts";

type Props = {
	readonly write: Write;
	/** The newest version's Markdown, and the reader's next one. */
	readonly base: string;
	readonly draft: string;
	readonly onBack: () => void;
};

/** The last look at a draft: a small fix, or a revision with a decision for every thread. */
export function Publish({ write, base, draft, onBack }: Props) {
	const { t, doc, view, set, consult, wordsOf } = usePage();
	const fixes = useWatch(write.fixes)?.rows;
	const action = useAction(write);
	const [isSmallFix, setIsSmallFix] = useState(false);
	const [takesFixes, setTakesFixes] = useState(true);
	const [note, setNote] = useState("");
	const [decided, setDecided] = useState<ReadonlyMap<string, boolean>>(new Map());
	const places = useMemo(() => placed(fixes ?? [], base, draft), [fixes, base, draft]);
	const taken = takesFixes ? places : [];
	const markdown = fixed(draft, taken);
	const reviewed = useMemo(() => review(doc, documentText(base), documentText(markdown)), [doc, base, markdown]);
	const changed = touched(reviewed);
	const leaves = ({ id, isDone }: Reviewed) => decided.get(id) ?? isDone;

	const publish = async () => {
		const next = {
			base: doc.latest,
			markdown,
			isSmallFix,
			isDraft: true,
			fixes: taken.map(({ fix }) => fix.fix),
			remove: isSmallFix ? [] : reviewed.filter(leaves).map(({ id }) => id),
			...(note.trim() && { note: note.trim() }),
		};
		const result = await action.run((ctx) => write.publish(next, ctx));
		if (result.kind === "done") set({ isEditing: false, asking: null, version: result.value.version });
	};
	return (
		<section aria-label={t("publishTitle", doc.latest + 1)} className={styles.settings}>
			<div className={styles.bar}>
				<strong className={styles.current}>{t("publishTitle", doc.latest + 1)}</strong>
				<Button disabled={markdown === base} onClick={publish} pending={action.pending}>
					{t("publish")}
				</Button>
				<Button hierarchy="tertiary" onClick={onBack}>
					{t("backToText")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
			<Radio.Group
				aria-label={t("publishAs")}
				onValueChange={(kind) => setIsSmallFix(kind === "fix")}
				value={isSmallFix ? "fix" : "revision"}
			>
				<div className={styles.choices}>
					{(["revision", "fix"] as const).map((kind) => (
						<SelectionControlAndLabel
							control={
								<Radio.Root value={kind}>
									<Radio.Indicator />
								</Radio.Root>
							}
							key={kind}
						>
							{t(kind === "fix" ? "asSmallFix" : "asRevision")}
						</SelectionControlAndLabel>
					))}
				</div>
			</Radio.Group>
			<Input
				aria-label={t("whatChanged")}
				maxLength={300}
				onValueChange={setNote}
				placeholder={t("whatChanged")}
				value={note}
			/>
			{places.length > 0 && (
				<SelectionControlAndLabel
					control={
						<Checkbox.Root checked={takesFixes} onCheckedChange={setTakesFixes}>
							<Checkbox.Indicator />
						</Checkbox.Root>
					}
				>
					{t("takeFixes", places.length)}
				</SelectionControlAndLabel>
			)}
			{isSmallFix && changed.length > 0 && (
				<p className={styles.warning}>{t("ratherRevision", changed.map(wordsOf).join(", "))}</p>
			)}
			{!isSmallFix && reviewed.length > 0 && (
				<>
					<div className={styles.acts}>
						<strong>{t("reviewThreads")}</strong>
						{consult !== undefined && view.asking === null && (
							<Button hierarchy="tertiary" onClick={() => set({ asking: { about: "draft" } })}>
								{t("askAgent")}
							</Button>
						)}
					</div>
					<p className={styles.hint}>{t("reviewHint")}</p>
					{view.asking?.about === "draft" && <AskBox asking={view.asking} />}
					<ul className={styles.rows}>
						{reviewed.map((row) => (
							<li key={row.id}>
								<div>
									<strong className={styles.cut}>{wordsOf(row.id)}</strong>
									<small className={styles.hint}>
										{t(doc.isResolved(row.id) ? "isResolved" : "isOpen")}, {t(WORDS[row.words])}
									</small>
									{doc.summary(row.id)?.text && <small>{doc.summary(row.id)?.text}</small>}
								</div>
								<SelectionControlAndLabel
									control={
										<Checkbox.Root
											checked={leaves(row)}
											onCheckedChange={(isLeaving) => setDecided(new Map(decided).set(row.id, isLeaving))}
										>
											<Checkbox.Indicator />
										</Checkbox.Root>
									}
								>
									{t("remove")}
								</SelectionControlAndLabel>
							</li>
						))}
					</ul>
				</>
			)}
		</section>
	);
}

const WORDS = { same: "wordsSame", edited: "wordsNowEdited", gone: "wordsGone" } as const;
