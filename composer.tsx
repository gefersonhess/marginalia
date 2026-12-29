import { Diagram } from "@earendil-works/elanor-markdown/react";
import { Button, Checkbox, Input, SelectionControlAndLabel } from "@earendil-works/elanor-react";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { useMakeIn } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { type Comment, DocumentKind } from "./contract.ts";
import { Said } from "./doc-link.tsx";
import { type FieldView, FieldViews } from "./field-views.tsx";
import { useFieldInView } from "./focus.ts";
import { FIRST_DIAGRAM } from "./insertions.tsx";
import { linkTo } from "./links.ts";
import styles from "./marginalia.module.css";
import { type Field, MarkdownField } from "./markdown-field.tsx";
import { usePage } from "./page.ts";
import { asBlock } from "./typing.ts";

const FENCE = /```mermaid\s*\n([\s\S]*?)(?:```|$)/;
const NAME_MAX = 80;
const DOCUMENT_NAME_MAX = 200;

type Props = { readonly heading: string; readonly action: string; readonly thread?: string; readonly after?: Comment };

/** Writes a comment: a new thread's first, or one in a level. `after` is the comment it answers. */
export function Composer({ heading, action, thread, after }: Props) {
	const page = usePage();
	const { t, view, comment, consult, workspace } = page;
	const makeIn = useMakeIn();
	const id = useId();
	const field = useFieldInView<Field>();
	const [body, setBody] = useState("");
	const [fieldView, setFieldView] = useState<FieldView>("write");
	const [hasCanvas, setHasCanvas] = useState(false);
	const [newName, setNewName] = useState<string | null>(null);
	const [asksAgent, setAsksAgent] = useState(after?.author.kind === "agent");
	const diagram = body.match(FENCE)?.[1]?.trim();
	const isUnnamed = newName?.trim() === "";
	const isEmpty = isUnnamed || (body.trim() === "" && !hasCanvas && newName === null);

	const addDiagram = () =>
		setBody(body + asBlock({ text: body, start: body.length, end: body.length }, FIRST_DIAGRAM).text);
	const send = () => {
		const { starting, writing, version } = view;
		if (isEmpty || comment === undefined) return;
		void page.run(
			async (ctx) => {
				const on = thread === undefined ? t("quoted", starting?.words ?? "") : page.wordsOf(thread);
				const name = t("canvasOn", on).slice(0, NAME_MAX);
				const canvas = hasCanvas && (await makeIn(workspace, BoardKind, { name, input: {} }, ctx)).thing;
				const from = linkTo(t("wordsIn", on, page.name), { document: page.document, thread: thread ?? null });
				const started = newName?.trim();
				const made =
					started &&
					(
						await makeIn(
							workspace,
							DocumentKind,
							{ name: started, input: { markdown: t("startedFrom", from) } },
							ctx,
						)
					).thing;
				const link = made && linkTo(started, { document: made, thread: null });
				const said = [body.trim(), link && t("startedDocument", link)].filter(Boolean).join("\n\n");
				const says = { ...(said && { body: said }), ...(canvas && { attached: canvas }) };
				if (starting === null) return comment.reply({ ...writing!, version, ...says }, ctx);
				return comment.startThread({ version, start: starting.start, end: starting.end, ...says }, ctx);
			},
			(made: { readonly comment: string; readonly thread?: string }) => {
				page.set({ starting: null, writing: null });
				if (made.thread !== undefined) page.openThread(made.thread);
				if (asksAgent) void page.run(async (ctx) => consult?.callAgent({ comment: made.comment }, ctx));
			},
		);
	};

	return (
		<div className={styles.composer}>
			<div className={styles.composerTop}>
				<strong className={styles.strong}>{heading}</strong>
				<FieldViews place="comment" onChange={setFieldView} value={fieldView} />
			</div>
			<div hidden={fieldView === "read"}>
				<MarkdownField label={heading} onChange={setBody} onSend={send} ref={field} value={body} />
			</div>
			{fieldView === "write" && diagram && <Diagram source={diagram} />}
			{fieldView !== "write" && (
				<section aria-label={t("preview")} className={styles.commentPreview}>
					{body.trim() === "" ? <p className={styles.hint}>{t("nothingYet")}</p> : <Said text={body} />}
				</section>
			)}
			{hasCanvas && (
				<p className={styles.hint}>
					{t("canvasComing")}{" "}
					<button className={styles.link} onClick={() => setHasCanvas(false)} type="button">
						{t("removeCanvas")}
					</button>
				</p>
			)}
			{newName !== null && (
				<div className={styles.composer}>
					<label className={styles.strong} htmlFor={`${id}-name`}>
						{t("newDocumentName")}
					</label>
					<Input
						autoFocus
						id={`${id}-name`}
						maxLength={DOCUMENT_NAME_MAX}
						onValueChange={setNewName}
						value={newName}
					/>
					<p className={styles.hint}>
						{t("newDocumentHint")}{" "}
						<button className={styles.link} onClick={() => setNewName(null)} type="button">
							{t("noNewDocument")}
						</button>
					</p>
				</div>
			)}
			{consult !== undefined && (
				<SelectionControlAndLabel
					control={
						<Checkbox.Root checked={asksAgent} onCheckedChange={setAsksAgent}>
							<Checkbox.Indicator />
						</Checkbox.Root>
					}
				>
					{t("agentReplies")}
				</SelectionControlAndLabel>
			)}
			<div className={styles.acts}>
				<Button disabled={isEmpty} onClick={send} pending={page.isPending}>
					{action}
				</Button>
				<Button hierarchy="tertiary" onClick={() => page.set({ starting: null, writing: null })}>
					{t("cancel")}
				</Button>
				<button className={styles.link} onClick={addDiagram} type="button">
					{t("addDiagram")}
				</button>
				{page.mayMake && newName === null && (
					<button className={styles.link} onClick={() => setNewName("")} type="button">
						{t("newDocument")}
					</button>
				)}
				{page.mayDraw && !hasCanvas && (
					<button className={styles.link} onClick={() => setHasCanvas(true)} type="button">
						{t("addCanvas")}
					</button>
				)}
			</div>
		</div>
	);
}
