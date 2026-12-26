import { type RefObject, useEffect, useRef } from "react";

/**
 * Focuses a field as it appears. It waits for the next frame: a note is drawn at the top of the margin first and moves to
 * its words before the paint, so scrolling to the field any sooner leaves the reader at the top.
 */
export function useFieldInView(): RefObject<HTMLTextAreaElement | null> {
	const field = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			field.current?.focus({ preventScroll: true });
			field.current?.scrollIntoView({ block: "nearest" });
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	return field;
}
