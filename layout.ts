export type Note = {
	readonly top: number;
	readonly height?: number;
	readonly isTag?: boolean;
	readonly isAway?: boolean;
};

export type Layout = {
	readonly notes: Readonly<Record<string, Note>>;
	readonly height: number;
	/** The lines from the words to their notes, as SVG paths. */
	readonly quiet: string;
	readonly strong: string;
};

export const NO_LAYOUT: Layout = { notes: {}, height: 0, quiet: "", strong: "" };

const LINE = 22;

type Shape = { readonly isTall: (id: string) => boolean; readonly isLabeled: (id: string) => boolean };

/**
 * Where each thread's note goes beside the text: at its words' last line, below the note before it. One that would run
 * into the open thread, or drift too far from its words, becomes a small tag at them.
 */
export function arrange(columns: HTMLElement, open: string | null, { isTall, isLabeled }: Shape): Layout {
	const home = columns.getBoundingClientRect();
	const margin = columns.querySelector("[data-margin]")!;
	const cards = [...margin.querySelectorAll<HTMLElement>("[data-card]")];
	const side = Math.round(margin.getBoundingClientRect().left - home.left);
	const textEnd = Math.round(columns.querySelector("article")!.getBoundingClientRect().right - home.left);
	const spotOf = (id: string) => {
		const line = [...columns.querySelectorAll(`article [data-marks~="${id}"]`)].at(-1)?.getClientRects();
		const rect = line && [...line].at(-1);
		return rect && { x: Math.round(rect.right - home.left), y: Math.round(rect.bottom - home.top) };
	};

	const notes: Record<string, Note> = {};
	const lead = cards.find((card) => card.dataset.card === open);
	const leadSpot = lead && spotOf(lead.dataset.card!);
	const from = leadSpot === undefined ? Number.POSITIVE_INFINITY : leadSpot.y - 1;
	const to = leadSpot === undefined ? Number.NEGATIVE_INFINITY : from + lead!.offsetHeight;
	if (leadSpot !== undefined) notes[open!] = { top: from };

	let floor = 0;
	let tagFloor = 0;
	let quiet = "";
	for (const card of cards) {
		const id = card.dataset.card!;
		if (id in notes) continue;
		const spot = spotOf(id);
		const wanted = spot === undefined ? Math.max(floor, to + 26) : spot.y - 1;
		const top = Math.max(floor, wanted);
		const isAway = spot === undefined || top - wanted > 30;
		const height = (isTall(id) ? 64 : 40) + (isAway || isLabeled(id) ? LINE : 0);
		const isBlocked = top < to + 10 && top + height > from - 8;
		if (spot !== undefined && (isBlocked || top - wanted > 110)) {
			const tag = Math.max(tagFloor, spot.y - 27);
			notes[id] = { top: tag, isTag: true };
			tagFloor = tag + 26;
			continue;
		}
		notes[id] = { top, height, isAway };
		if (spot !== undefined && !isAway) quiet += `M${textEnd + 10} ${spot.y}H${side - 40}L${side} ${top + 1}`;
		floor = top + (card === lead ? card.offsetHeight : height) + 10;
	}
	const strong = leadSpot === undefined ? "" : `M${leadSpot.x} ${leadSpot.y}H${side}`;
	return { notes, height: Math.max(floor, to, 0) + 60, quiet, strong };
}
