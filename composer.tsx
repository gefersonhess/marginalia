import { Diagram } from "@earendil-works/elanor-markdown/react";
import { Button, Checkbox, SelectionControlAndLabel, TextArea } from "@earendil-works/elanor-react";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { useMakeIn } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import type { Comment } from "./contract.ts";
import { useFieldInView } from "./focus.ts";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";

const FENCE = /```mermaid\s*\n([\s\S]*?)(?:```|$)/;
const FIRST_DIAGRAM = '\n```mermaid\nflowchart LR\n  A["First step"] --> B["Next step"]\n```\n';
const NAME_MAX = 80;

type Props = { readonly heading: string; readonly action: string; readonly thread?: string; readonly after?: Comment };

/** Writes a comment: a new thread's first, or one in a level. `after` is the comment it answers. */
export function Composer({ heading, action, thread, after }: Props) {
	const page = usePage();
	const { t, view, comment, consult, workspace } = page;
	const makeIn = useMakeIn();
	const id = useId();
	const field = useFieldInView();
	const [body, setBody] = useState("");
	const [hasCanvas, setHasCanvas] = useState(false);
	const [asksAgent, setAsksAgent] = useState(after?.author.kind === "agent");
	const diagram = body.match(FENCE)?.[1]?.trim();
	const isEmpty = body.trim() === "" && !hasCanvas;

	const send = () => {
		const { starting, writing, sides, version } = view;
		if (isEmpty || comment === undefined) return;
		void page.run(
			async (ctx) => {
				const on = thread === undefined ? t("quoted", starting?.words ?? "") : page.wordsOf(thread);
				const name = t("canvasOn", on).slice(0, NAME_MAX);
				const canvas = hasCanvas && (await makeIn(workspace, BoardKind, { name, input: {} }, ctx)).thing;
				const says = { ...(body.trim() && { body }), ...(canvas && { attached: canvas }) };
				if (starting === null) return comment.reply({ ...writing!, version, ...says }, ctx);
				return comment.startThread({ version, start: starting.start, end: starting.end, ...says }, ctx);
			},
			(made: { readonly comment: string; readonly thread?: string }) => {
				const isSide = writing !== null && page.doc.comment(writing.level) !== undefined;
				page.set({
					starting: null,
					writing: null,
					...(made.thread === undefined ? {} : { open: made.thread, base: null, sides: new Set() }),
					...(isSide ? { sides: new Set(sides).add(writing.level) } : {}),
				});
				if (asksAgent) void page.run(async (ctx) => consult?.callAgent({ comment: made.comment }, ctx));
			},
		);
	};

	return (
		<div className={styles.composer}>
			<label className={styles.strong} htmlFor={id}>
				{heading}
			</label>
			<TextArea
				id={id}
				onKeyDown={(event) => event.key === "Enter" && (event.metaKey || event.ctrlKey) && send()}
				onValueChange={setBody}
				ref={field}
				rows={3}
				value={body}
			/>
			{diagram && <Diagram source={diagram} />}
			{hasCanvas && (
				<p className={styles.hint}>
					{t("canvasComing")}{" "}
					<button className={styles.link} onClick={() => setHasCanvas(false)} type="button">
						{t("removeCanvas")}
					</button>
				</p>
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
				<button className={styles.link} onClick={() => setBody(body + FIRST_DIAGRAM)} type="button">
					{t("addDiagram")}
				</button>
				{page.mayDraw && !hasCanvas && (
					<button className={styles.link} onClick={() => setHasCanvas(true)} type="button">
						{t("addCanvas")}
					</button>
				)}
			</div>
		</div>
	);
}
