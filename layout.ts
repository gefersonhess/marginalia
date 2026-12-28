export type Layout = {
	/** Where each thread's mark goes, and `"card"`: where the open thread does. */
	readonly tops: Readonly<Record<string, number>>;
	readonly height: number;
};

export const NO_LAYOUT: Layout = { tops: {}, height: 0 };

const PIN = 32;
const CARD_HEAD = 28;
const BELOW = 60;

/** Puts each thread's mark, and the open thread, at the last line of its words. Marks that would overlap stack. */
export function arrange(columns: HTMLElement, open: string | null): Layout {
	const home = columns.getBoundingClientRect();
	const lineOf = (id: string) => {
		const words = [...columns.querySelectorAll(`article [data-marks~="${id}"]`)].at(-1);
		const rect = words && [...words.getClientRects()].at(-1);
		if (rect !== undefined) return (rect.top + rect.bottom) / 2 - home.top;
		const block = columns.querySelector(`article [data-older~="${id}"]`)?.getBoundingClientRect();
		return (block?.bottom ?? home.top) - home.top - PIN / 2;
	};
	const tops: Record<string, number> = {};
	let floor = 0;
	for (const { dataset } of columns.querySelectorAll<HTMLElement>("[data-pin]")) {
		const top = Math.max(floor, Math.round(lineOf(dataset.pin!) - PIN / 2));
		tops[dataset.pin!] = top;
		floor = top + PIN;
	}
	const card = columns.querySelector<HTMLElement>("[data-margin] [data-card]");
	if (card === null || open === null) return { tops, height: 0 };
	const top = Math.max(0, Math.round(lineOf(open) - CARD_HEAD));
	return { tops: { ...tops, card: top }, height: top + card.offsetHeight + BELOW };
}
