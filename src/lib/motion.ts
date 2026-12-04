export function pop(target: Element | null | undefined) {
	if (!(target instanceof SVGElement || target instanceof HTMLElement)) return;
	target.classList.remove("pop");
	void target.getBoundingClientRect();
	target.classList.add("pop");
}
