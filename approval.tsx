import type { Static } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ToolApproval } from "./contract.ts";
import styles from "./marginalia.module.css";
import { messages } from "./messages.ts";

/** What the agent wants to run, line by line as it would, and who it is for. */
export function ApprovalDescription({ input }: { readonly input: Static<typeof ToolApproval.input> }) {
	const { t } = useMessages(messages);
	return (
		<>
			<code className={styles.call}>{input.call}</code>{" "}
			{t("approvalFor", input.person, input.document, input.question)}
		</>
	);
}
