import { Popover } from "@earendil-works/elanor-react";
import { ExpandMoreIcon } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";
import { day } from "./thread.tsx";

export function VersionMenu() {
	const { t, doc, view, go } = usePage();
	const [isOpen, setIsOpen] = useState(false);
	return (
		<Popover.Root onOpenChange={setIsOpen} open={isOpen}>
			<Popover.Trigger className={styles.current}>
				{t("version", view.version)}
				<ExpandMoreIcon aria-hidden />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start">
					<Popover.Popup className={styles.versions}>
						{doc.versions.toReversed().map(({ version, author, note, at, isSmallFix }) => {
							const here = doc.threadsIn(version).filter(({ place }) => place.quote !== null);
							const changed = here.filter(({ id }) => doc.changedAfter(id, version) !== undefined).length;
							const threads = t("threads", here.length);
							const choose = () => {
								setIsOpen(false);
								go(version);
							};
							return (
								<button aria-current={version === view.version} key={version} onClick={choose} type="button">
									<strong>{t(version === doc.latest ? "currentVersion" : "version", version)}</strong>
									{isSmallFix && <small>{t("smallFix")}</small>}
									<small>{t("versionBy", day(at), author.kind === "agent" ? t("agent") : author.name)}</small>
									{note && <span>{note}</span>}
									<small>{changed > 0 ? t("threadsChangedLater", threads, changed) : threads}</small>
								</button>
							);
						})}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
