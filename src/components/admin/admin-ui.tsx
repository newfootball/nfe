import type { ReactNode } from "react";
import type { Locale } from "../../lib/messages";
import type { moderationMessages } from "../../lib/moderation-messages";
import { cn } from "../../lib/utils";

export type T = (typeof moderationMessages)[Locale];
export const eyebrow =
	"font-label font-medium tracking-[0.16em] uppercase text-[11.5px] text-muted-foreground";
export const mono = "font-mono text-[12px] text-muted-foreground break-all";

export const day = (iso: string | null, locale: Locale) =>
	iso
		? new Date(iso).toLocaleDateString(locale, {
				day: "2-digit",
				month: "short",
				year: "numeric",
				timeZone: "UTC",
			})
		: "—";

export function Row({
	title,
	meta,
	children,
	aside,
}: {
	title: ReactNode;
	meta: ReactNode;
	children?: ReactNode;
	aside?: ReactNode;
}) {
	return (
		<article className="grid gap-3 border-b border-hair py-5 sm:grid-cols-[1fr_auto] sm:gap-6">
			<div className="space-y-2 min-w-0">
				<h2 className="font-semibold leading-snug text-[15.5px]">{title}</h2>
				<div className="space-y-1 text-[13px] text-muted-foreground">
					{meta}
				</div>
				{children}
			</div>
			{aside && (
				<div className="flex flex-wrap items-start gap-2 sm:justify-end">
					{aside}
				</div>
			)}
		</article>
	);
}

export function Badge({
	children,
	hot,
}: {
	children: ReactNode;
	hot?: boolean;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 font-label font-medium tracking-[0.14em] uppercase text-[10.5px]",
				hot ? "text-primary" : "text-muted-foreground",
			)}
		>
			<span
				aria-hidden="true"
				className={cn(
					"size-1.5 rounded-full",
					hot ? "bg-primary" : "border border-muted-foreground",
				)}
			/>
			{children}
		</span>
	);
}
