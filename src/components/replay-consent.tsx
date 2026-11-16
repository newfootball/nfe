import { lazy, Suspense, useEffect, useState } from "react";
import type { Locale } from "../lib/messages";
import { CANONICAL_ORIGIN } from "../lib/seo";
import type { ReplayChoice as Choice } from "./replay-consent-banner";

const STORAGE_KEY = "nfe-replay-consent";
const OPEN_EVENT = "nfe:replay-consent";
const MAX_AGE_MS = 182 * 24 * 60 * 60 * 1000;
const RECORDER = {
	src: "https://umami.msadawaheri.fr/recorder.js",
	websiteId: "580c2b47-7dce-46e0-b352-e1292572eed5",
};

// The banner UI loads only when a choice is missing or the visitor reopens it.
const ReplayConsentBanner = lazy(() => import("./replay-consent-banner"));
const manage = { fr: "Préférences cookies", en: "Cookie preferences" } as const;

function readChoice(): Choice | null {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const { choice, at } = JSON.parse(raw) as {
			choice?: unknown;
			at?: unknown;
		};
		if (choice !== "granted" && choice !== "denied") return null;
		if (typeof at !== "number" || Date.now() - at > MAX_AGE_MS) return null;
		return choice;
	} catch {
		return null;
	}
}

function saveChoice(choice: Choice) {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({ choice, at: Date.now() }),
		);
	} catch {}
}

function loadRecorder() {
	if (document.querySelector(`script[src="${RECORDER.src}"]`)) return;
	const script = document.createElement("script");
	script.src = RECORDER.src;
	script.defer = true;
	script.dataset.websiteId = RECORDER.websiteId;
	document.head.append(script);
}

export function openReplayConsent() {
	window.dispatchEvent(new Event(OPEN_EVENT));
}

export function ReplayConsent({ locale }: { locale: Locale }) {
	const [open, setOpen] = useState(false);
	useEffect(() => {
		if (window.location.origin !== CANONICAL_ORIGIN) return;
		const choice = readChoice();
		if (choice === "granted") loadRecorder();
		if (!choice) setOpen(true);
		const reopen = () => setOpen(true);
		window.addEventListener(OPEN_EVENT, reopen);
		return () => window.removeEventListener(OPEN_EVENT, reopen);
	}, []);
	if (!open) return null;
	const decide = (choice: Choice) => {
		const wasGranted = readChoice() === "granted";
		saveChoice(choice);
		setOpen(false);
		if (choice === "granted") loadRecorder();
		else if (wasGranted) window.location.reload();
	};
	return (
		<Suspense fallback={null}>
			<ReplayConsentBanner locale={locale} onDecide={decide} />
		</Suspense>
	);
}

export function ReplayConsentLink({
	locale,
	className,
}: {
	locale: Locale;
	className?: string;
}) {
	return (
		<button type="button" onClick={openReplayConsent} className={className}>
			{manage[locale]}
		</button>
	);
}
