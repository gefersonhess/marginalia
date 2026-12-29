import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ForumIcon, type RouteShape, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { ApprovalDescription } from "./approval.tsx";
import { DocumentKind, DocumentView, RequestEntry, ToolApproval } from "./contract.ts";
import { messages } from "./messages.ts";
import { RequestRow } from "./request-row.tsx";
import { SYNC_READ, SyncSettings } from "./sync-settings.tsx";
import { DOCUMENT_READ, DocumentScreen } from "./view.tsx";

/** The thread a link asks for. */
const threadRoute: RouteShape<string | null> = {
	parse: ([thread = null, ...inner]) => ({ value: thread, inner }),
	format: (thread) => (thread === null ? [] : [thread]),
};

export default defineFacet((_host, self) => {
	thingPage(self, DocumentKind, {
		title: messages.message("kindTitle"),
		icon: ForumIcon,
		views: [
			{
				id: DocumentView,
				title: messages.message("view"),
				area: "main",
				component: DocumentScreen,
				read: DOCUMENT_READ,
				keepMounted: true,
				route: threadRoute,
			},
		],
		settings: { component: SyncSettings, read: SYNC_READ },
	});
	thingMention(self, DocumentKind, { title: messages.message("kindTitle"), icon: ForumIcon });
	requestForm(self, ToolApproval, undefined, { description: ApprovalDescription });
	entryRenderer(self, RequestEntry, RequestRow);
	self.contribute(Translations, messages.translations);
});
