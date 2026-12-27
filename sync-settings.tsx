import { Button, Checkbox, CopyButton, Input, Radio, SelectionControlAndLabel } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentProps, useId, useState } from "react";
import type { DocumentKind, SyncTarget } from "./contract.ts";
import styles from "./marginalia.module.css";
import { messages } from "./messages.ts";
import { slugOf } from "./text.ts";

export const SYNC_READ = ["name", "sync"] as const;

type Props = ThingSettingsProps<typeof DocumentKind, typeof SYNC_READ>;

/** Where an Admin has a discussion copied to. Everyone else reads it. */
export function SyncSettings({ workspace, held, readOnly }: Props) {
	const { name, sync } = held.data;
	const { t } = useMessages(messages);
	const manage = readOnly ? undefined : held.can.manage;
	const action = useAction(held);
	const id = useId();
	const [draft, setDraft] = useState<Partial<SyncTarget>>({});
	const target = {
		folder: `docs/discussions/${slugOf(name, "discussion")}`,
		branch: null,
		isPushed: false,
		...sync?.to,
		...draft,
	};
	const { machine, repository, folder, branch, isPushed } = target;
	if (manage === undefined)
		return <p className={styles.hint}>{sync === null ? t("syncOff") : `${sync.to.repository}: ${sync.to.folder}`}</p>;

	const change = (patch: Partial<SyncTarget>) => setDraft((now) => ({ ...now, ...patch }));
	const save = async (next: SyncTarget | null) => {
		const result = await action.run((ctx) => manage.syncTo({ target: next }, ctx));
		if (result.kind === "done") setDraft({});
	};
	const place = machine && repository ? { machine, folder: repository as Folder } : null;
	const parent = folder.split("/").slice(0, -1).join("/");
	const line = `Read ${parent}/README.md before changing something a discussion decided.`;
	return (
		<section aria-label={t("syncTitle")} className={styles.settings}>
			<strong>{t("syncTitle")}</strong>
			<p className={styles.hint}>{t("repositoryReaders")}</p>
			<div className={styles.field}>
				<span>{t("repository")}</span>
				<LocationPicker
					empty={messages.message("chooseRepository")}
					look="row"
					onChange={(to) => change({ machine: to.machine, repository: to.folder })}
					value={place}
					workspace={workspace}
				/>
			</div>
			<div className={styles.named}>
				<label htmlFor={`${id}-folder`}>{t("folderIn")}</label>
				<Input
					id={`${id}-folder`}
					maxLength={500}
					onValueChange={(text) => change({ folder: text })}
					value={folder}
				/>
			</div>
			<Radio.Group
				aria-label={t("where")}
				onValueChange={(where) => change({ branch: where === "branch" ? "discussions" : null })}
				value={branch === null ? "files" : "branch"}
			>
				<div className={styles.choices}>
					{(["files", "branch"] as const).map((where) => (
						<SelectionControlAndLabel
							control={
								<Radio.Root value={where}>
									<Radio.Indicator />
								</Radio.Root>
							}
							key={where}
						>
							{t(where === "files" ? "workingCopy" : "ownBranch")}
						</SelectionControlAndLabel>
					))}
				</div>
			</Radio.Group>
			{branch !== null && (
				<>
					<div className={styles.named}>
						<label htmlFor={`${id}-branch`}>{t("branchName")}</label>
						<Input
							id={`${id}-branch`}
							maxLength={200}
							onValueChange={(text) => change({ branch: text })}
							value={branch}
						/>
					</div>
					<SelectionControlAndLabel
						control={
							<Checkbox.Root checked={isPushed} onCheckedChange={(on) => change({ isPushed: on })}>
								<Checkbox.Indicator />
							</Checkbox.Root>
						}
					>
						{t("pushes")}
					</SelectionControlAndLabel>
				</>
			)}
			<div className={styles.acts}>
				<Button
					disabled={place === null || folder.trim() === "" || branch?.trim() === ""}
					onClick={() =>
						machine &&
						repository &&
						save({
							machine,
							repository,
							folder: folder.trim(),
							branch: branch?.trim() ?? null,
							isPushed: branch !== null && isPushed,
						})
					}
					pending={action.pending}
				>
					{t("saveSync")}
				</Button>
				{sync !== null && (
					<Button hierarchy="tertiary" onClick={() => save(null)}>
						{t("stopSync")}
					</Button>
				)}
			</div>
			<ErrorLine text={action.error} />
			{sync !== null && branch === null && (
				<>
					<p className={styles.hint}>{t("agentsLine")}</p>
					<div className={styles.field}>
						<code>{line}</code>
						<CopyButton aria-label={t("copyLine")} copiedLabel={t("copied")} density="compact" value={line} />
					</div>
				</>
			)}
		</section>
	);
}

type Folder = NonNullable<Extract<ComponentProps<typeof LocationPicker>, { takes?: "folder" }>["value"]>["folder"];
