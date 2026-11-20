import { type RefObject, useLayoutEffect, useRef } from "react";
import { consentMessages } from "../lib/consent-messages";
import type { Locale } from "../lib/messages";
import { Button } from "./ui/button";

export type ReplayChoice = "granted" | "denied";

/** Bottom padding that lets every control scroll above a fixed banner. */
export function bannerReserve(viewportHeight: number, bannerTop: number) {
	return Math.max(0, Math.ceil(viewportHeight - bannerTop) + 8);
}

function useReservedSpace(banner: RefObject<HTMLElement | null>) {
	useLayoutEffect(() => {
		const node = banner.current;
		if (!node) return;
		const body = document.body;
		const previous = body.style.paddingBottom;
		const reserve = () => {
			body.style.paddingBottom = `${bannerReserve(
				window.innerHeight,
				node.getBoundingClientRect().top,
			)}px`;
		};
		reserve();
		const observer = new ResizeObserver(reserve);
		observer.observe(node);
		window.addEventListener("resize", reserve);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", reserve);
			body.style.paddingBottom = previous;
		};
	}, [banner]);
}

export default function ReplayConsentBanner({
	locale,
	onDecide,
}: {
	locale: Locale;
	onDecide: (choice: ReplayChoice) => void;
}) {
	const t = consentMessages[locale];
	const banner = useRef<HTMLElement>(null);
	useReservedSpace(banner);
	return (
		<section
			ref={banner}
			aria-labelledby="replay-consent-title"
			className="fixed inset-x-4 bottom-[calc(76px+env(safe-area-inset-bottom))] z-50 max-w-lg rounded-lg border border-border mx-auto p-3 bg-background shadow-lg sm:bottom-4 sm:p-4"
		>
			<h2
				id="replay-consent-title"
				className="text-sm font-semibold sm:text-base"
			>
				{t.title}
			</h2>
			<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
				{t.body}{" "}
				<a href={`/${locale}/cookies`} className="underline underline-offset-4">
					{t.more}
				</a>
			</p>
			<div className="grid grid-cols-2 gap-2 mt-2 sm:mt-3">
				<Button
					variant="outline"
					type="button"
					onClick={() => onDecide("denied")}
				>
					{t.refuse}
				</Button>
				<Button
					variant="outline"
					type="button"
					onClick={() => onDecide("granted")}
				>
					{t.accept}
				</Button>
			</div>
		</section>
	);
}
