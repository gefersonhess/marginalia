import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type EntryRendererProps, MessageMention } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { DocumentKind, type RequestData } from "./contract.ts";
import styles from "./marginalia.module.css";
import { messages } from "./messages.ts";

const HEADINGS = {
	question: "askedQuestion",
	comment: "askedReply",
	summary: "askedSummary",
	change: "askedChange",
} as const;

/** A request from a document, in the session's transcript. */
export function RequestRow({ entry, session }: EntryRendererProps<RequestData>) {
	const { t } = useMessages(messages);
	const { document, name, kind, words } = entry.data;
	const subject = useMemo(() => ({ workspace: session, thing: document }), [session, document]);
	return (
		<div className={styles.request}>
			<span className={styles.hint}>{t(HEADINGS[kind])}</span>
			<MessageMention label={name} subject={subject} type={thingMentionType(DocumentKind).name} />
			{(kind === "question" || kind === "comment") && <p>{words}</p>}
		</div>
	);
}
