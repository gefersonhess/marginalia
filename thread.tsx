import { Diagram } from "@earendil-works/elanor-markdown/react";
import { Button, CopyButton, IconButton } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { AddIcon, CloseIcon, ExpandMoreIcon, HostedView, LinkIcon, useLinks } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import { AskBox } from "./ask.tsx";
import { Composer } from "./composer.tsx";
import type { Comment } from "./contract.ts";
import { Said } from "./doc-link.tsx";
import type { Note } from "./layout.ts";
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
	return [
		...(doc.edit(thread, version) === undefined ? [] : [t("textEdited")]),
		...(later === undefined ? [] : [t("changedIn", later)]),
		...(removedIn === undefined || removedIn <= version ? [] : [t("removedLater", removedIn)]),
	];
}

function Fold({ isOpen, onClick, children }: { isOpen: boolean; onClick: () => void; children: ReactNode }) {
	return (
		<button aria-expanded={isOpen} className={styles.fold} onClick={onClick} type="button">
			<ExpandMoreIcon aria-hidden />
			{children}
		</button>
	);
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

/** A closed thread: its first comment and how much is in it, or a small tag at its words when there is no room. */
export function ClosedCard({ thread, note }: { readonly thread: string; readonly note?: Note }) {
	const page = usePage();
	const { t, doc, openThread, nameOf, wordsOf } = page;
	const count = doc.count(thread);
	const place = note === undefined ? undefined : { insetBlockStart: note.top };
	const [first] = doc.inside(thread);
	if (first === undefined) return null;
	if (note?.isTag) {
		const label = t("openThreadOn", t("comments", count), wordsOf(thread));
		return (
			<div className={styles.tag} data-card={thread} style={place}>
				<button aria-label={label} onClick={() => openThread(thread)} title={label} type="button">
					<AddIcon aria-hidden />
					{count}
				</button>
			</div>
		);
	}
	const labels = [...(note?.isAway ? [t("on", wordsOf(thread))] : []), ...changesOf(thread, page)];
	return (
		<div className={styles.card} data-card={thread} style={place}>
			<button aria-expanded="false" className={styles.closed} onClick={() => openThread(thread)} type="button">
				{labels.length > 0 && <small className={styles.cut}>{labels.join(". ")}</small>}
				<span>
					<span className={`${styles.cut} ${styles.lead}`}>
						<strong>{nameOf(first.comment)}</strong> {plain(first.body)}
					</span>
					<span className={styles.more}>
						<ExpandMoreIcon aria-hidden />
						{count > 1 ? t("replies", count - 1) : t("reply")}
					</span>
				</span>
			</button>
		</div>
	);
}

export function OpenCard({ thread, note }: { readonly thread: string; readonly note?: Note }) {
	const page = usePage();
	const { t, doc, view, set, comment, run, openThread, resolve, wordsOf } = page;
	const { version, base, isAllOpen } = view;
	const isResolved = doc.isResolved(thread);
	const isHere = doc.place(thread, version)?.quote !== null;
	const removedIn = doc.removedIn(thread);
	const isRemoved = removedIn !== undefined && removedIn <= version;
	const start = base === null ? undefined : doc.comment(base);
	const expand = () => {
		const open = doc.sidesOf(thread).filter((id) => !doc.isResolved(id));
		set({ isAllOpen: !isAllOpen, wide: new Set(), sides: new Set(isAllOpen ? [] : open) });
	};
	const reopen = () => run(async (ctx) => comment?.reopen({ level: thread }, ctx));
	return (
		<section
			aria-label={wordsOf(thread)}
			className={styles.open}
			data-card={thread}
			style={note === undefined ? undefined : { insetBlockStart: note.top }}
		>
			<header className={styles.head}>
				<strong className={`${styles.cut} ${styles.topic}`}>{wordsOf(thread)}</strong>
				<span className={styles.hint}>{t("comments", doc.count(thread))}</span>
				<button className={styles.link} onClick={expand} type="button">
					{isAllOpen ? t("foldAll") : t("expandAll")}
				</button>
				{comment !== undefined && (
					<button className={styles.link} onClick={() => (isResolved ? reopen() : resolve(thread))} type="button">
						{isResolved ? t("reopenThread") : t("resolveThread")}
					</button>
				)}
				<CopyThreadLink thread={thread} />
				<CopyId level={thread} />
				<IconButton aria-label={t("close")} onClick={() => openThread(null)}>
					<CloseIcon />
				</IconButton>
			</header>
			{removedIn !== undefined && !isRemoved && <p className={styles.hint}>{t("removedLater", removedIn)}</p>}
			<Wording thread={thread} />
			{isResolved && !isHere && !isRemoved && <SummaryBox level={thread} title={t("resolvedSummary")} />}
			{start === undefined ? (
				<Level label={t("replyToThread")} level={thread} />
			) : (
				<>
					<Trail thread={thread} top={start} />
					<CommentRow comment={start} isTop />
					<Level
						label={t(doc.inside(start.comment).length > 0 ? "replyInSide" : "startSide")}
						level={start.comment}
					/>
				</>
			)}
		</section>
	);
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

/** The way back up from a side thread shown as the card's top. */
function Trail({ thread, top }: { readonly thread: string; readonly top: Comment }) {
	const { t, doc, set, wordsOf, nameOf } = usePage();
	const above = doc.levels(top.level).slice(0, -1).toReversed();
	const steps = [
		{ who: t("mainThread"), text: wordsOf(thread), base: null },
		...above.map((id) => {
			const comment = doc.comment(id)!;
			return { who: nameOf(id), text: plain(comment.body), base: comment.level === thread ? null : id };
		}),
	];
	const middle = { who: t("moreBetween", steps.length - 3), text: "", base: steps.at(-3)?.base ?? null };
	const shown = steps.length <= 4 ? steps : [steps[0]!, middle, ...steps.slice(-2)];
	return (
		<nav className={styles.trail}>
			{shown.map(({ who, text, base }) => (
				<button
					key={`${base}:${who}`}
					onClick={() => set({ base, writing: null, asking: null })}
					title={t("backUp")}
					type="button"
				>
					<strong>{who}</strong> <span className={styles.cut}>{text}</span>
				</button>
			))}
		</nav>
	);
}

function Level({ level, label }: { readonly level: string; readonly label: string }) {
	const { t, doc, view, set } = usePage();
	const { isAllOpen, wide, sides, writing } = view;
	const comments = doc.inside(level);
	const isLong = comments.length > LONG && !isAllOpen && !wide.has(level);
	const isFolded = ({ comment }: Comment, i: number) =>
		isLong &&
		i > 1 &&
		i < comments.length - 5 &&
		!sides.has(comment) &&
		!doc.isResolved(comment) &&
		writing?.level !== comment;
	const groups: { readonly isFolded: boolean; readonly comments: Comment[] }[] = [];
	comments.forEach((comment, i) => {
		const last = groups.at(-1);
		if (last?.isFolded === isFolded(comment, i)) last.comments.push(comment);
		else groups.push({ isFolded: isFolded(comment, i), comments: [comment] });
	});
	return (
		<>
			{groups.map((group) => {
				const [first] = group.comments;
				if (!group.isFolded || group.comments.length === 1) {
					return group.comments.map((comment) => <CommentRow comment={comment} key={comment.comment} />);
				}
				const withSides = group.comments.filter(({ comment }) => doc.inside(comment).length > 0).length;
				const { length } = group.comments;
				return (
					<Fold isOpen={false} key={first!.comment} onClick={() => set({ wide: new Set(wide).add(level) })}>
						{withSides > 0 ? t("moreWithSides", length, withSides) : t("moreComments", length)}
					</Fold>
				);
			})}
			<LevelEnd label={label} level={level} />
		</>
	);
}

/** Where a level goes on: what is being written or asked there, or the way to start. */
function LevelEnd({ level, label }: { readonly level: string; readonly label: string }) {
	const { t, doc, view, set, comment, consult, waits, nameOf } = usePage();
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
			</div>
		</>
	);
}

function CommentRow({ comment: row, isTop = false }: { readonly comment: Comment; readonly isTop?: boolean }) {
	const { t, doc, set, comment, nameOf, isTooDeep, openSide } = usePage();
	const { comment: id, level, replyTo, author, question, quote, body, attached, version, at } = row;
	const target = replyTo === null ? undefined : doc.comment(replyTo);
	const isNext = target !== undefined && doc.inside(level).at(doc.inside(level).indexOf(row) - 1) === target;
	const name = question ? t("agentFor", author.name) : nameOf(id);
	const isOnOther = version !== undefined && version !== doc.startedIn(row.thread);
	const startSide = () => {
		set({ writing: { level: id }, asking: null, starting: null });
		if (isTooDeep(id)) openSide(id);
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
			{!isTop && <SideThread comment={id} />}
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

/** The level under a comment, folded until someone opens it. */
function SideThread({ comment: id }: { readonly comment: string }) {
	const page = usePage();
	const { t, doc, view, comment, run, openSide, closeSide, isTooDeep, resolve, nameOf } = page;
	const [first] = doc.inside(id);
	const isOpen = view.sides.has(id);
	const isUsed = view.writing?.level === id || (view.asking?.about === "level" && view.asking.level === id);
	if (first === undefined) {
		return isUsed ? (
			<div className={styles.nested}>
				<LevelEnd label={t("startSide")} level={id} />
			</div>
		) : null;
	}
	const count = t("comments", doc.count(id));
	const toggle = () => (isOpen ? closeSide(id) : openSide(id));
	const reopen = () =>
		run(
			async (ctx) => comment?.reopen({ level: id }, ctx),
			() => openSide(id),
		);
	return (
		<div className={styles.nested}>
			{doc.isResolved(id) ? (
				<SummaryBox level={id} title={t("sideResolved", count)}>
					<Fold isOpen={isOpen} onClick={toggle}>
						{t(isOpen ? "hide" : "show", count)}
					</Fold>
					{comment !== undefined && (
						<button className={styles.link} onClick={reopen} type="button">
							{t("reopen")}
						</button>
					)}
				</SummaryBox>
			) : (
				<div className={styles.side}>
					<Fold isOpen={isOpen} onClick={toggle}>
						<strong>{t(isTooDeep(id) ? "goToSide" : "sideThreadCount", count)}</strong>
						{!isOpen && (
							<span className={styles.cut}>
								{nameOf(first.comment)}: {plain(first.body)}
							</span>
						)}
					</Fold>
					{isOpen && comment !== undefined && (
						<button className={styles.link} onClick={() => resolve(id)} type="button">
							{t("resolve")}
						</button>
					)}
					{isOpen && <CopyId level={id} />}
				</div>
			)}
			{isOpen && <Level label={t("replyInSide")} level={id} />}
		</div>
	);
}
