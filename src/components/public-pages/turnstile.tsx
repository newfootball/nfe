import { useEffect, useRef } from "react";

type TurnstileApi = {
	render: (
		element: HTMLElement,
		options: Record<string, unknown>,
	) => string | undefined;
	reset: (widgetId: string) => void;
	remove: (widgetId: string) => void;
};
declare global {
	interface Window {
		turnstile?: TurnstileApi;
	}
}

const scriptSrc =
	"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<TurnstileApi> | undefined;

function loadTurnstile() {
	if (window.turnstile) return Promise.resolve(window.turnstile);
	loading ??= new Promise<TurnstileApi>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = scriptSrc;
		script.async = true;
		script.onload = () =>
			window.turnstile ? resolve(window.turnstile) : reject();
		script.onerror = () => {
			loading = undefined;
			reject();
		};
		document.head.append(script);
	});
	return loading;
}

export function TurnstileWidget({
	siteKey,
	locale,
	resetKey,
	onToken,
}: {
	siteKey: string;
	locale: "fr" | "en";
	resetKey: number;
	onToken: (token: string) => void;
}) {
	const container = useRef<HTMLDivElement>(null);
	const widget = useRef<string | undefined>(undefined);
	const callback = useRef(onToken);
	callback.current = onToken;

	useEffect(() => {
		let cancelled = false;
		loadTurnstile()
			.then((api) => {
				if (cancelled || !container.current) return;
				widget.current = api.render(container.current, {
					sitekey: siteKey,
					language: locale,
					theme: "auto",
					callback: (token: string) => callback.current(token),
					"expired-callback": () => callback.current(""),
					"error-callback": () => callback.current(""),
				});
			})
			.catch(() => callback.current(""));
		return () => {
			cancelled = true;
			if (widget.current) window.turnstile?.remove(widget.current);
			widget.current = undefined;
		};
	}, [siteKey, locale]);

	useEffect(() => {
		if (resetKey && widget.current) {
			callback.current("");
			window.turnstile?.reset(widget.current);
		}
	}, [resetKey]);

	return <div ref={container} className="min-h-[65px]" />;
}
