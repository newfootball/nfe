import { useEffect, useState } from "react";
import type { Locale } from "../lib/messages";
import { CANONICAL_ORIGIN } from "../lib/seo";
import { Button } from "./ui/button";

const STORAGE_KEY = "nfe-replay-consent";
const OPEN_EVENT = "nfe:replay-consent";
const MAX_AGE_MS = 182 * 24 * 60 * 60 * 1000;
const RECORDER = {
	src: "https://umami.msadawaheri.fr/recorder.js",
	websiteId: "580c2b47-7dce-46e0-b352-e1292572eed5",
};

type Choice = "granted" | "denied";

const copy = {
	fr: {
		title: "Enregistrement des sessions",
		body: "Avec votre accord, nous enregistrons anonymement votre navigation (clics, défilement, pages vues) pour corriger les bugs et améliorer NFE. Aucun cookie publicitaire.",
		accept: "Accepter",
		refuse: "Refuser",
		more: "En savoir plus",
		manage: "Préférences cookies",
	},
	en: {
		title: "Session recording",
		body: "With your consent, we anonymously record your browsing (clicks, scrolling, pages viewed) to fix bugs and improve NFE. No advertising cookies.",
		accept: "Accept",
		refuse: "Refuse",
		more: "Learn more",
		manage: "Cookie preferences",
	},
} as const;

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
	const t = copy[locale];
	const decide = (choice: Choice) => {
		const wasGranted = readChoice() === "granted";
		saveChoice(choice);
		setOpen(false);
		if (choice === "granted") loadRecorder();
		else if (wasGranted) window.location.reload();
	};
	return (
		<section
			aria-labelledby="replay-consent-title"
			className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-lg rounded-lg border border-border bg-background p-4 shadow-lg sm:bottom-4"
		>
			<h2 id="replay-consent-title" className="font-semibold">
				{t.title}
			</h2>
			<p className="mt-1 text-sm text-muted-foreground">
				{t.body}{" "}
				<a href="/cookies" className="underline underline-offset-4">
					{t.more}
				</a>
			</p>
			<div className="mt-3 grid grid-cols-2 gap-2">
				<Button
					variant="outline"
					type="button"
					onClick={() => decide("denied")}
				>
					{t.refuse}
				</Button>
				<Button
					variant="outline"
					type="button"
					onClick={() => decide("granted")}
				>
					{t.accept}
				</Button>
			</div>
		</section>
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
			{copy[locale].manage}
		</button>
	);
}
