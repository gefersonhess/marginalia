import { Diagram } from "@earendil-works/elanor-markdown/react";
import { Button, CopyButton, IconButton } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CloseIcon,
	HostedView,
	LinkIcon,
	SubdirectoryArrowRightIcon,
	useLinks,
} from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { AskBox } from "./ask.tsx";
import { Composer } from "./composer.tsx";
import type { Comment } from "./contract.ts";
import { Said } from "./doc-link.tsx";
import { linkTo } from "./links.ts";
import styles from "./marginalia.module.css";
import { type Page, usePage } from "./page.ts";
import { SummaryBox } from "./summary.tsx";
import { blockAt, oneLine, shortId } from "./text.ts";

const LONG = 10;
const FENCE = /```mermaid\s*\n[\s\S]*?(?:```|$)/g;

const LINKS = /\[((?:\\.|[^\]\\])*)\]\([^)\s]*\)/g;
const WORDS_MAX = 80;

const plain = (body: string) =>
	oneLine(
		body
			.replace(FENCE, " ")
			.replace(LINKS, "$1")
			.replace(/[*_`#>\\]/g, ""),
	);

export const day = (at: number) =>
	new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** The labels that say a thread's words changed, before or after the version shown. */
export function changesOf(thread: string, { t, doc, view: { version } }: Page): readonly string[] {
	const later = doc.changedAfter(thread, version);
	const removedIn = doc.removedIn(thread);
	const isGone = doc.place(thread, version)?.quote === null;
	return [
		...(isGone ? [t("changedIn", doc.lastSeen(thread, version).version + 1)] : []),
		...(doc.edit(thread, version) === undefined ? [] : [t("textEdited")]),
		...(later === undefined ? [] : [t("changedIn", later)]),
		...(removedIn === undefined || removedIn <= version ? [] : [t("removedLater", removedIn)]),
	];
}

/** Copies the id a level has in exported files, for pointing an agent or a commit at it. */
function CopyId({ level }: { readonly level: string }) {
	const { t } = usePage();
	return <CopyButton aria-label={t("copyId")} copiedLabel={t("copied")} density="compact" value={shortId(level)} />;
}

/** Copies a link to a thread, for a comment or a text in any document. */
function CopyThreadLink({ thread }: { readonly thread: string }) {
	const { t, document, name, wordsOf } = usePage();
	const words = wordsOf(thread);
	const cut = words.length > WORDS_MAX ? `${words.slice(0, WORDS_MAX)}…` : words;
	const value = linkTo(t("wordsIn", cut, name), { document, thread });
	return (
		<CopyButton
			aria-label={t("copyLink")}
			copiedLabel={t("copied")}
			density="compact"
			icon={<LinkIcon />}
			value={value}
		/>
	);
}

/** Whether a level is open or resolved, as a sign before its words. */
function Status({ isResolved }: { readonly isResolved: boolean }) {
	return isResolved ? <CheckIcon aria-hidden /> : <span aria-hidden className={styles.ring} />;
}

/** What a level says in one line: its summary, or its last comment while it is open. */
function useGist(): (level: string) => string {
	const { t, doc, nameOf } = usePage();
	return (level) => {
		const summary = doc.summary(level);
		if (summary?.waiting) return t("summarizing", t("comments", doc.count(level)));
		if (summary !== null) return summary.text || t("noSummary");
		const last = doc.inside(level).at(-1);
		return last === undefined ? "" : `${nameOf(last.comment)}: ${plain(last.body)}`;
	};
}

type Listed = { readonly thread: string; readonly isOpen?: boolean };

/** A thread's mark in the margin: a count while it is open, a check once it is resolved. */
export function Pin({ thread, isOpen = false, top }: Listed & { readonly top: number }) {
	const page = usePage();
	const { t, doc, openThread } = page;
	const isResolved = doc.isResolved(thread);
	const count = doc.count(thread);
	const left = isResolved ? doc.openSidesOf(thread).length : 0;
	const label = [stateOf(thread, page), t("on", page.wordsOf(thread)), ...changesOf(thread, page)].join(". ");
	return (
		<button
			aria-expanded={isOpen}
			aria-label={label}
			className={styles.pin}
			data-pin={thread}
			data-resolved={isResolved || undefined}
			onClick={() => openThread(isOpen ? null : thread)}
			style={{ insetBlockStart: top }}
			title={label}
			type="button"
		>
			{isResolved ? <CheckIcon aria-hidden /> : count}
			{left > 0 && <span className={styles.dot} />}
		</button>
	);
}

/** A closed thread in the list beside the text. */
export function ListedThread({ thread }: Listed) {
	const page = usePage();
	const { doc, openThread, wordsOf } = page;
	const gist = useGist();
	const isSettled = doc.isResolved(thread) && doc.openSidesOf(thread).length === 0;
	return (
		<button aria-expanded="false" className={styles.item} onClick={() => openThread(thread)} type="button">
			<small className={styles.cut}>{[wordsOf(thread), ...changesOf(thread, page)].join(". ")}</small>
			<span className={styles.cut}>{gist(thread)}</span>
			<small data-live={!isSettled || undefined}>{stateOf(thread, page)}</small>
		</button>
	);
}

function stateOf(level: string, { t, doc }: Page): string {
	const count = t("comments", doc.count(level));
	const isResolved = doc.isResolved(level);
	const left = isResolved ? doc.openSidesOf(level).length : 0;
	return [t(isResolved ? "resolvedCount" : "openCount", count), ...(left > 0 ? [t("sidesOpen", left)] : [])].join(
		", ",
	);
}

/** The open thread: its main thread, or one side thread with the way back above it. */
export function OpenCard({ thread, top }: { readonly thread: string; readonly top?: number }) {
	const page = usePage();
	const { t, doc, view, set, openThread, wordsOf } = page;
	const { version, base, isUnfolded } = view;
	const card = useRef<HTMLElement>(null);
	useKeptStep(card, base ?? thread);
	const removedIn = doc.removedIn(thread);
	const isRemoved = removedIn !== undefined && removedIn <= version;
	const start = base === null ? undefined : doc.comment(base);
	const level = start?.comment ?? thread;
	const isFolded = start === undefined && !isUnfolded && doc.isResolved(thread);
	const left = isFolded ? doc.openSidesOf(thread).length : 0;
	const unfold = () => set({ isUnfolded: !isUnfolded });
	return (
		<section
			aria-label={wordsOf(thread)}
			className={styles.open}
			data-card={thread}
			ref={card}
			style={top === undefined ? undefined : { insetBlockStart: top }}
		>
			<header className={styles.head}>
				<strong className={`${styles.cut} ${styles.topic}`}>{wordsOf(thread)}</strong>
				<CopyThreadLink thread={thread} />
				<CopyId level={level} />
				<IconButton aria-label={t("close")} onClick={() => openThread(null)}>
					<CloseIcon />
				</IconButton>
			</header>
			{start === undefined ? (
				<>
					{removedIn !== undefined && !isRemoved && <p className={styles.hint}>{t("removedLater", removedIn)}</p>}
					<Wording thread={thread} />
				</>
			) : (
				<>
					<Trail thread={thread} top={start} />
					<div>
						<small className={styles.hint}>{t("sideOn")}</small>
						<CommentRow comment={start} isTop />
					</div>
				</>
			)}
			{!isRemoved && (
				<SummaryBox level={level}>
					{start === undefined && (
						<button aria-expanded={isUnfolded} className={styles.link} onClick={unfold} type="button">
							{t(isUnfolded ? "hide" : "show", t("comments", doc.count(thread)))}
						</button>
					)}
				</SummaryBox>
			)}
			{left > 0 && (
				<button className={styles.link} onClick={unfold} type="button">
					{t("sidesOpen", left)}
				</button>
			)}
			{(!isFolded || isRemoved) && <Comments level={level} />}
			<LevelEnd
				label={t(
					start === undefined ? "replyToThread" : doc.inside(level).length > 0 ? "replyInSide" : "startSide",
				)}
				level={level}
			/>
		</section>
	);
}

/** Keeps the reader's place when the card goes to another level: at its top, or on the way back at the side thread left. */
function useKeptStep(card: RefObject<HTMLElement | null>, level: string) {
	const { doc } = usePage();
	const shown = useRef(level);
	useEffect(() => {
		if (shown.current === level) return;
		const above = doc.levels(shown.current);
		const left = above[above.indexOf(level) - 1];
		shown.current = level;
		const step = left && card.current?.querySelector<HTMLElement>(`[data-side="${left}"]`);
		const next = step || card.current?.querySelector<HTMLElement>("nav button:last-child");
		next?.focus({ preventScroll: true });
		(step || card.current)?.scrollIntoView({ block: "nearest" });
	}, [card, doc, level]);
}

/** What the thread's words were, or became, in another version. */
function Wording({ thread }: { readonly thread: string }) {
	const { t, doc, view, go, textOf } = usePage();
	const { version } = view;
	const last = doc.lastSeen(thread, version);
	const edit = doc.edit(thread, version);
	const later = doc.changedAfter(thread, version);
	const open = (to: number) => (
		<button className={styles.link} onClick={() => go(to)} type="button">
			{t("openVersion", to)}
		</button>
	);
	if (doc.place(thread, version)?.quote === null) {
		const text = textOf(last.version);
		const block = text && blockAt(text, last.start);
		const cut = (from: number, to: number) => text?.text.slice(from, to);
		const end = block === undefined ? last.end : Math.max(last.end, block.start + block.text.length);
		return (
			<div className={styles.wording}>
				<div className={styles.acts}>
					<strong>{t(last.diagram ? "diagramChanged" : "wordsChanged", last.version + 1)}</strong>
					{open(last.version)}
				</div>
				{last.diagram && block ? (
					<Diagram source={block.text} />
				) : (
					<p>
						{block && cut(block.start, last.start)}
						<mark data-look="plain">{cut(last.start, last.end) ?? last.quote}</mark>
						{cut(last.end, end)}
					</p>
				)}
			</div>
		);
	}
	return (
		<>
			{edit !== undefined && (
				<div className={styles.wording}>
					<div className={styles.acts}>
						<strong>{t(last.diagram ? "diagramChanged" : "wordsEdited", edit.version)}</strong>
						{open(edit.before.version)}
					</div>
					{!last.diagram && (
						<p>
							<mark data-look="plain">{edit.before.quote}</mark>
						</p>
					)}
				</div>
			)}
			{later !== undefined && (
				<div className={styles.wording}>
					<div className={styles.acts}>
						<strong>{t("laterChanged", later)}</strong>
						{open(later)}
					</div>
				</div>
			)}
		</>
	);
}

/** The way back from a side thread, from the main thread down to the level above it. */
function Trail({ thread, top }: { readonly thread: string; readonly top: Comment }) {
	const { t, doc, openLevel, nameOf } = usePage();
	const above = doc.levels(top.level).slice(0, -1).toReversed();
	const steps = [
		{ level: thread, text: t("mainThread") },
		...above.map((id) => ({ level: id, text: `${nameOf(id)}: ${plain(doc.comment(id)!.body)}` })),
	];
	const middle = { level: steps.at(-3)?.level ?? thread, text: t("moreBetween", steps.length - 3) };
	const shown = steps.length <= 4 ? steps : [steps[0]!, middle, ...steps.slice(-2)];
	return (
		<nav aria-label={t("backUp")} className={styles.trail}>
			{shown.map(({ level, text }, i) => (
				<button
					key={level}
					onClick={() => openLevel(level)}
					style={{ paddingInlineStart: `${i}rem` }}
					type="button"
				>
					{i === 0 ? <ChevronLeftIcon aria-hidden /> : <SubdirectoryArrowRightIcon aria-hidden />}
					<span className={styles.cut}>{text}</span>
				</button>
			))}
		</nav>
	);
}

function Comments({ level }: { readonly level: string }) {
	const { t, doc, view, set } = usePage();
	const { wide } = view;
	const comments = doc.inside(level);
	const isLong = comments.length > LONG && !wide.has(level);
	const middle = isLong ? comments.slice(2, -5) : [];
	const withSides = middle.filter(({ comment }) => doc.inside(comment).length > 0).length;
	const rowsOf = (rows: readonly Comment[]) => rows.map((row) => <CommentRow comment={row} key={row.comment} />);
	if (!isLong) return rowsOf(comments);
	return (
		<>
			{rowsOf(comments.slice(0, 2))}
			<button className={styles.link} onClick={() => set({ wide: new Set(wide).add(level) })} type="button">
				{withSides > 0 ? t("moreWithSides", middle.length, withSides) : t("moreComments", middle.length)}
			</button>
			{rowsOf(comments.slice(-5))}
		</>
	);
}

/** Where a level goes on: what is being written or asked there, or the way to start. */
function LevelEnd({ level, label }: { readonly level: string; readonly label: string }) {
	const { t, doc, view, set, comment, consult, waits, run, resolve, nameOf } = usePage();
	const { writing, asking } = view;
	const last = doc.inside(level).at(-1);
	if (asking?.about === "level" && asking.level === level) return <AskBox asking={asking} />;
	if (writing?.level === level) {
		const target = writing.replyTo === undefined ? undefined : doc.comment(writing.replyTo);
		const heading = target === undefined ? label : t("replyTo", nameOf(target.comment));
		const thread = doc.levels(level).at(-1)!;
		const after = target ?? last ?? doc.comment(level);
		return (
			<Composer
				action={t(last === undefined ? "startSide" : "reply")}
				heading={writing.quote ? t("withWords", heading, writing.quote) : heading}
				key={`${level}:${writing.replyTo}`}
				thread={thread}
				{...(after && { after })}
			/>
		);
	}
	if (comment === undefined) return null;
	const isResolved = doc.isResolved(level);
	const isEmpty = last === undefined;
	const settle = () => (isResolved ? run((ctx) => comment.reopen({ level }, ctx)) : resolve(level));
	return (
		<>
			{last?.asked && (
				<p className={styles.hint}>{t(waits.has(last.comment) ? "waitsForApproval" : "agentReplying")}</p>
			)}
			<div className={styles.end}>
				<button onClick={() => set({ writing: { level }, asking: null, starting: null })} type="button">
					{label}
				</button>
				{consult !== undefined && (
					<Button hierarchy="tertiary" onClick={() => set({ asking: { about: "level", level }, writing: null })}>
						{t("askAgent")}
					</Button>
				)}
				{!isEmpty && (
					<Button hierarchy="tertiary" onClick={settle}>
						{t(isResolved ? "reopen" : "resolve")}
					</Button>
				)}
			</div>
		</>
	);
}

function CommentRow({ comment: row, isTop = false }: { readonly comment: Comment; readonly isTop?: boolean }) {
	const { t, doc, set, comment, nameOf, openLevel } = usePage();
	const { comment: id, level, replyTo, author, question, quote, body, attached, version, at } = row;
	const target = replyTo === null ? undefined : doc.comment(replyTo);
	const isNext = target !== undefined && doc.inside(level).at(doc.inside(level).indexOf(row) - 1) === target;
	const name = question ? t("agentFor", author.name) : nameOf(id);
	const isOnOther = version !== undefined && version !== doc.startedIn(row.thread);
	const startSide = () => {
		openLevel(id);
		set({ writing: { level: id } });
	};
	return (
		<>
			<article className={styles.comment}>
				<div className={styles.by}>
					<strong>{isOnOther ? t("onVersion", name, version) : name}</strong>
					{author.imported && <small className={styles.hint}>{t("imported")}</small>}
					<time dateTime={new Date(at).toISOString()}>{day(at)}</time>
					{comment !== undefined && !isTop && (
						<>
							<button
								className={styles.quiet}
								onClick={() => set({ writing: { level, replyTo: id }, asking: null, starting: null })}
								type="button"
							>
								{t("reply")}
							</button>
							{doc.inside(id).length === 0 && (
								<button className={styles.quiet} onClick={startSide} type="button">
									{t("sideThread")}
								</button>
							)}
						</>
					)}
				</div>
				{target !== undefined && !isNext && (
					<p className={styles.re}>{t("inReplyTo", nameOf(target.comment), plain(target.body))}</p>
				)}
				{quote && <p className={styles.quote}>{quote}</p>}
				{question && <p className={styles.re}>{t("askedBy", author.name, question)}</p>}
				{body && (
					<div className={styles.said} data-comment={id}>
						<Said text={body} />
					</div>
				)}
				{attached !== null && <Attached thing={attached} />}
			</article>
			{!isTop && <SideStep comment={id} />}
		</>
	);
}

/** A thing shown in a comment, such as a canvas. It takes the mouse only while in use, so it never traps a scroll. */
function Attached({ thing }: { readonly thing: ThingId }) {
	const { t, workspace } = usePage();
	const links = useLinks();
	const [isUsed, setIsUsed] = useState(false);
	const [piece, setPiece] = useState<readonly string[]>([]);
	const target = useMemo(() => ({ kind: "thing", workspace, thing }) as const, [workspace, thing]);
	return (
		<div className={styles.attached} data-attached={thing} data-used={isUsed}>
			<div className={styles.stage} inert={!isUsed}>
				<HostedView onPiece={setPiece} piece={piece} target={target} />
			</div>
			<div className={styles.acts}>
				<Button hierarchy="secondary" onClick={() => setIsUsed(!isUsed)}>
					{t(isUsed ? "doneCanvas" : "useCanvas")}
				</Button>
				<button className={styles.link} onClick={() => links.open(target)} type="button">
					{t("openCanvas")}
				</button>
			</div>
		</div>
	);
}

/** The side thread under a comment, as a box that opens it on its own. */
function SideStep({ comment: id }: { readonly comment: string }) {
	const page = usePage();
	const gist = useGist();
	if (page.doc.inside(id).length === 0) return null;
	const isResolved = page.doc.isResolved(id);
	return (
		<button className={styles.sideStep} data-side={id} onClick={() => page.openLevel(id)} type="button">
			<span className={styles.status} data-resolved={isResolved || undefined}>
				<Status isResolved={isResolved} />
				<span>
					<span className={styles.gist}>{gist(id)}</span>
					<small>{page.t("sideState", stateOf(id, page))}</small>
				</span>
			</span>
			<ChevronRightIcon aria-hidden />
		</button>
	);
}
