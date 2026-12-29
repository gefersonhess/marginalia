import type { EditorView } from "@codemirror/view";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useAction, useSelection, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { Choices } from "./choices.tsx";
import { AllDocuments } from "./contract.ts";
import { linkTo } from "./links.ts";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";

const SHOWN = 8;

type Props = {
	readonly view: EditorView;
	/** What was typed after `[[`. */
	readonly words: string;
	readonly onChoose: (link: string) => void;
	readonly onClose: () => void;
};

/** The documents that fit what was typed. */
export function Documents({ view, words, onChoose, onClose }: Props) {
	const { t, document: here } = usePage();
	const documents = useReadable();
	const sought = words.trim().toLowerCase();
	const found = documents.rows
		.filter(({ row, name }) => row !== here && name.toLowerCase().includes(sought))
		.sort((a, b) => Number(b.name.toLowerCase().startsWith(sought)) - Number(a.name.toLowerCase().startsWith(sought)))
		.slice(0, SHOWN);
	const places = useTargetNames({ workspaces: found.map(({ parent }) => parent) });
	return (
		<>
			{found.length === 0 && (
				<p className={styles.hint}>{t(documents.isLoading ? "loadingDocuments" : "noDocuments")}</p>
			)}
			<Choices
				choices={found.map(({ row, name, parent }) => ({
					key: row,
					face: (
						<>
							<span className={styles.cut}>{name}</span>
							<small className={styles.cut}>{places.workspaces.get(parent)?.name}</small>
						</>
					),
					choose: () => onChoose(linkTo(name, { document: row, thread: null })),
				}))}
				label={t("documents")}
				onClose={onClose}
				view={view}
			/>
		</>
	);
}

/** Every document the reader may open. Someone who has no role in the whole Pi gets those of this place. */
function useReadable() {
	const { workspace } = usePage();
	const everywhere = useSelection(AllDocuments, { workspace: PI_WORKSPACE });
	const here = useSelection(AllDocuments, { workspace });
	const { run, pending } = useAction();
	const list = everywhere.kind === "ready" || everywhere.kind === "loading" ? everywhere : here;
	const more = list.kind === "ready" && list.moreAfter && !pending ? list.more : undefined;
	useEffect(() => {
		if (more !== undefined) void run((ctx) => more(ctx));
	}, [more, run]);
	return { rows: list.kind === "ready" ? list.rows : [], isLoading: list.kind === "loading" || pending };
}
