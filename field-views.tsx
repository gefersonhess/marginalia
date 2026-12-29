import { SegmentedControl } from "@earendil-works/elanor-react";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";
import { type Place, Shortcuts } from "./shortcuts.tsx";

export type FieldView = "write" | "both" | "read";

type Props = { readonly place: Place; readonly value: FieldView; readonly onChange: (value: FieldView) => void };

/** Shows the Markdown, how it reads, or both. */
export function FieldViews({ place, value, onChange }: Props) {
	const { t } = usePage();
	return (
		<div className={styles.fieldViews}>
			<SegmentedControl.Root
				aria-label={t("writeOrRead")}
				density="compact"
				onValueChange={([to]) => to !== undefined && onChange(to as FieldView)}
				value={[value]}
			>
				<SegmentedControl.Item value="write">{t("writeView")}</SegmentedControl.Item>
				<SegmentedControl.Item value="both">{t("bothView")}</SegmentedControl.Item>
				<SegmentedControl.Item value="read">{t("readView")}</SegmentedControl.Item>
			</SegmentedControl.Root>
			<Shortcuts place={place} />
		</div>
	);
}
