import { Markdown, type MarkdownLinkProps, markdownComponents } from "@earendil-works/elanor-markdown/react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { useLinks, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import type { MouseEvent, ReactNode } from "react";
import { expect } from "./arrivals.ts";
import { DocumentKind, DocumentView } from "./contract.ts";
import { type Target, targetOf } from "./links.ts";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";

type Props = { readonly to: Target; readonly children: ReactNode };

/** A link to a document or a thread, or only its words for a reader who can't open that. */
export function DocLink({ to: { document, thread }, children }: Props) {
	const { t, workspace, document: here, showThread } = usePage();
	const links = useLinks();
	const names = useTargetNames({ things: [document as ThingId], at: workspace });
	const found = names.things.get(document as ThingId);
	if (found?.kind !== DocumentKind.name) {
		const isKnown = !names.loading;
		return (
			<span className={styles.lost} {...(isKnown && { title: t("cantOpen") })}>
				{children}
			</span>
		);
	}
	const target = { kind: "thing", workspace: found.workspace, thing: found.thing } as const;
	const view = thread === null ? undefined : ({ kind: "view", view: DocumentView, piece: [thread] } as const);
	const follow = (event: MouseEvent) => {
		if (thread === null || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
			return;
		event.preventDefault();
		if (document === here) {
			showThread(thread);
			return;
		}
		expect({ document, thread });
		links.open(target);
	};
	return (
		<a className={styles.docLink} href={links.href(target, view)} onClick={follow} title={found.name}>
			{children}
		</a>
	);
}

/** Markdown drops an address it doesn't know, so it gets one as a path of this page. */
const asPath = (url: string) => (targetOf(url) === undefined ? url : `/${url}`);

function SaidLink(props: MarkdownLinkProps) {
	const { target, children } = props;
	const to = target.kind === "web" ? targetOf(target.href.slice(1)) : undefined;
	if (to !== undefined) return <DocLink to={to}>{children}</DocLink>;
	return <markdownComponents.link {...props} />;
}

const COMPONENTS = { link: SaidLink };

/** What someone wrote in a comment or an answer. */
export function Said({ text }: { readonly text: string }) {
	return <Markdown breaks components={COMPONENTS} text={text} urlTransform={asPath} />;
}
