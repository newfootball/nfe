import type { ReactNode } from "react";
import type { Locale } from "../../lib/messages";
import type { MessagingError } from "../../lib/messaging-contract";
import { messagingMessages } from "../../lib/messaging-messages";
import { Button } from "../ui/button";

export function errorText(error: unknown, locale: Locale) {
	const key = error instanceof Error ? error.message : String(error);
	return (
		messagingMessages[locale].errors[key as MessagingError] ??
		messagingMessages[locale].errors.unavailable
	);
}
export const field =
	"w-full rounded-[10px] border border-hair bg-background text-sm placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:outline-none";
export const kicker =
	"font-label text-[11px] uppercase tracking-[0.16em] text-muted-foreground";

export function PageHead({
	title,
	children,
}: {
	title: string;
	children?: ReactNode;
}) {
	return (
		<header className="flex items-center justify-between gap-3 border-b border-hair pb-4">
			<h1 className="font-oswald text-2xl font-bold uppercase tracking-wide">
				{title}
			</h1>
			<div className="flex items-center gap-2">{children}</div>
		</header>
	);
}
export function Status({ children }: { children: ReactNode }) {
	return (
		<p role="status" className="py-6 text-center text-sm text-muted-foreground">
			{children}
		</p>
	);
}
export function Failure({
	children,
	onRetry,
	label,
}: {
	children: ReactNode;
	onRetry?: () => void;
	label?: string;
}) {
	return (
		<p
			role="alert"
			className="flex items-center justify-between gap-3 border-l-2 border-primary py-2 pl-3 text-sm"
		>
			<span>{children}</span>
			{onRetry && (
				<Button variant="outline" size="sm" onClick={onRetry}>
					{label}
				</Button>
			)}
		</p>
	);
}
