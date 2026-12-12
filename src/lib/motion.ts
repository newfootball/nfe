export function pop(target: Element | null | undefined) {
	if (!(target instanceof SVGElement || target instanceof HTMLElement)) return;
	target.classList.remove("pop");
	void target.getBoundingClientRect();
	target.classList.add("pop");
}
export function pageTransitions() {
	if (typeof window === "undefined") return true;
	const installed =
		window.matchMedia?.("(display-mode: standalone)").matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true;
	return !installed;
}
