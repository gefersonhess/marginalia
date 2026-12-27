import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type ComponentPageOptions, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type DocumentId, DocumentKind, DocumentView, type SyncTarget } from "../contract.ts";
import { SYNC_READ, SyncSettings } from "../sync-settings.tsx";

const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

function Settings({ workspace, document }: { readonly workspace: WorkspaceId; readonly document: DocumentId }) {
	const hold = useThing(DocumentKind, workspace, document, SYNC_READ);
	if (hold.kind !== "ready") return null;
	const part = { workspace, thing: document, held: hold.held, readOnly: false, kept: null, route: NO_ROUTE };
	return <SyncSettings {...part} />;
}

async function opened(options: ComponentPageOptions) {
	const page = await componentPage(options);
	const document = await page.make(DocumentKind, { name: "Job queue", input: { markdown: "# Queue" } });
	const inPi = await page.things.placesIn(page.pi);
	const things = await Promise.all(inPi.map(({ thing }) => page.things.thing(thing)));
	const machine = things.find((row) => row?.kind === ThisDevice.name)!.thing as MachineId;
	const ref = await page.host.get(DocumentKind.contract, { workspace: page.team, thing: document }, context);
	return { page, document, machine, ref };
}

describe("syncing", () => {
	it("is set up by an Admin, and says under the text's bar how it stands", async () => {
		const { page, document, machine, ref } = await opened({ as: "owner" });
		const manage = withTicks(ref, "manage")!;
		const target: SyncTarget = {
			machine,
			repository: "/not/there",
			folder: "docs/discussions/queue",
			branch: null,
			isPushed: false,
		};
		await manage.syncTo({ target }, context);
		const chosen = () => {
			const { args } = page.calls.log.filter(({ method }) => method === "syncTo").at(-1)!;
			return (args[0] as { readonly target: SyncTarget }).target;
		};
		page.render(<Settings document={document} workspace={page.team} />);
		await page.screen.findByText(/Read docs\/discussions\/README\.md before/);
		await page.user.click(await page.screen.findByRole("radio", { name: /Commits/ }));
		await page.user.click(await page.screen.findByRole("checkbox", { name: /Push the branch/ }));
		await page.user.click(page.screen.getByRole("button", { name: "Save" }));
		await waitFor(() => assert.deepEqual(chosen(), { ...target, branch: "discussions", isPushed: true }));

		await page.user.click(page.screen.getByRole("radio", { name: /Files/ }));
		await page.user.click(page.screen.getByRole("button", { name: "Save" }));
		await waitFor(() => assert.deepEqual(chosen(), target));

		page.show(document, DocumentView);
		await page.screen.findByText("1 change not synced yet");
		await page.user.click(page.screen.getByRole("button", { name: "Sync now" }));
		await page.screen.findByText(/Sync stopped: \/not\/there isn't there/);

		page.render(<Settings document={document} workspace={page.team} />);
		await page.user.click(await page.screen.findByRole("button", { name: "Stop syncing" }));
		await waitFor(() => assert.equal(page.screen.queryByRole("button", { name: "Stop syncing" }), null));
	});

	it("is only read in the settings by an Editor", async () => {
		const { page, document } = await opened({ as: "editor" });
		page.render(<Settings document={document} workspace={page.team} />);
		await page.screen.findByText("This discussion isn't synced to a repository.");
		assert.equal(page.screen.queryByRole("button", { name: "Save" }), null);
	});
});
