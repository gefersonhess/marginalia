import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, TextArea } from "@earendil-works/elanor-react";
import { CloseIcon } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Question } from "./contract.ts";
import { useFieldInView } from "./focus.ts";
import styles from "./marginalia.module.css";
import { type Asking, type Page, usePage } from "./page.ts";

/** Asks the session's agent; only the person who asks reads the answer, until they post it. */
export function AskBox({ asking }: { readonly asking: Asking }) {
	const page = usePage();
	const { t, doc, view, set, answers, consult, waits, run } = page;
	const version = asking.about === "draft" ? doc.latest : view.version;
	const answer = answers.find((row) => row.answer === asking.answer);
	const drop = () => {
		const { answer: id } = asking;
		if (id !== undefined) void run(async (ctx) => consult?.discard({ answer: id }, ctx));
	};
	const close = () => {
		drop();
		set({ asking: null, starting: null });
	};
	const again = () => {
		drop();
		const { answer: _, ...rest } = asking;
		set({ asking: rest });
	};
	const ask = (question: string) => {
		if (question.trim() === "") return;
		void run(
			async (ctx) => consult?.ask({ question: question.trim(), version, ...subjectOf(asking) }, ctx),
			(made) => made && set({ asking: { ...asking, answer: made.answer } }),
		);
	};
	return (
		<section aria-label={t("askTheAgent")} className={styles.private}>
			<div className={styles.privateTitle}>
				<strong>{t("askTheAgent")}</strong>
				<IconButton aria-label={t("close")} onClick={close}>
					<CloseIcon />
				</IconButton>
			</div>
			<p className={styles.hint}>{t("askAbout", aboutOf(asking, page))}</p>
			{answer === undefined ? (
				<QuestionField ask={ask} asking={asking} />
			) : (
				<>
					<p className={styles.strong}>{answer.question}</p>
					{answer.body === null ? (
						<p className={styles.hint}>{t(waits.has(answer.answer) ? "waitsForApproval" : "reading")}</p>
					) : (
						<div className={styles.said}>
							<Markdown breaks text={answer.body} />
						</div>
					)}
					<div className={styles.acts}>
						{answer.body !== null && <Posts answer={answer.answer} asking={asking} />}
						<Button hierarchy="tertiary" onClick={again}>
							{t("askElse")}
						</Button>
					</div>
				</>
			)}
		</section>
	);
}

function QuestionField({ asking, ask }: { readonly asking: Asking; readonly ask: (question: string) => void }) {
	const page = usePage();
	const { t, answers, set, isPending } = page;
	const [draft, setDraft] = useState("");
	const field = useFieldInView();
	return (
		<>
			<div className={styles.chips}>
				{suggestionsFor(asking, page).map((text) => (
					<button key={text} onClick={() => ask(text)} type="button">
						{text}
					</button>
				))}
				{asking.about === "document" &&
					answers
						.filter(({ level }) => level === undefined)
						.map(({ answer, question }) => (
							<button key={answer} onClick={() => set({ asking: { ...asking, answer } })} type="button">
								{question}
							</button>
						))}
			</div>
			<TextArea
				aria-label={t("yourQuestion")}
				onKeyDown={(event) => {
					if (event.key !== "Enter" || event.shiftKey) return;
					event.preventDefault();
					ask(draft);
				}}
				onValueChange={setDraft}
				placeholder={t("yourQuestion")}
				ref={field}
				rows={2}
				value={draft}
			/>
			<div className={styles.acts}>
				<Button disabled={draft.trim() === ""} onClick={() => ask(draft)} pending={isPending}>
					{t("ask")}
				</Button>
			</div>
		</>
	);
}

/** Where an answer about words or a level can be posted. */
function Posts({ asking, answer }: { readonly asking: Asking; readonly answer: string }) {
	const { t, view, set, comment, run, isPending } = usePage();
	if (comment === undefined || asking.about === "document" || asking.about === "draft") return null;
	if (asking.about === "words") {
		const { start, end } = asking.on;
		const { version } = view;
		const post = () =>
			run(
				(ctx) => comment.startThread({ version, start, end, answer }, ctx),
				({ thread }) => set({ asking: null, starting: null, open: thread, base: null }),
			);
		return (
			<Button onClick={post} pending={isPending}>
				{t("startWithThis")}
			</Button>
		);
	}
	const { level, side, quote } = asking;
	const postIn = (to: string) =>
		run(
			(ctx) => comment.reply({ level: to, version: view.version, answer, ...(quote && { quote }) }, ctx),
			() => set({ asking: null, ...(to === level ? {} : { sides: new Set(view.sides).add(to) }) }),
		);
	return (
		<>
			<Button onClick={() => postIn(level)} pending={isPending}>
				{t("postToThread")}
			</Button>
			{side !== undefined && (
				<Button hierarchy="secondary" onClick={() => postIn(side)} pending={isPending}>
					{t("postAsSide")}
				</Button>
			)}
		</>
	);
}

function subjectOf(asking: Asking): Pick<Question, "level" | "quote" | "isOnDraft"> {
	if (asking.about === "document") return {};
	if (asking.about === "draft") return { isOnDraft: true };
	if (asking.about === "words") return { quote: asking.on.words.slice(0, 2_000) };
	return { level: asking.level, ...(asking.quote && { quote: asking.quote.slice(0, 2_000) }) };
}

function aboutOf(asking: Asking, { t, view }: Page): string {
	if (asking.about === "document") return t("version", view.version);
	if (asking.about === "draft") return t("yourDraft");
	const words = asking.about === "words" ? asking.on.words : asking.quote;
	return words ? t("quoted", words) : t("thisThread");
}

function suggestionsFor(asking: Asking, { t, doc, view }: Page): readonly string[] {
	if (asking.about === "document") return [t("undecided"), t("answerFirst"), t("drawWhole")];
	if (asking.about === "draft") return [t("settlesThreads"), t("contradicts")];
	if (asking.about === "words") return [t("explain"), t("wrong"), t("discussed")];
	const isOnOldText = doc.place(doc.levels(asking.level).at(-1)!, view.version)?.quote === null;
	return [...(isOnOldText ? [t("settles")] : []), t("landed"), t("draw"), t("missing")];
}
