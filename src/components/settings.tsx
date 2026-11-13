import type { ReactNode } from "react";
import { cn } from "../lib/utils";

export function SettingsHeader({
	eyebrow,
	title,
	children,
}: {
	eyebrow: string;
	title: string;
	children?: ReactNode;
}) {
	return (
		<header className="pb-5 border-b border-hair">
			<p className="font-label font-medium tracking-[0.16em] uppercase text-[11.5px] text-muted-foreground">
				{eyebrow}
			</p>
			<h1 className="mt-1.5 font-display font-normal leading-[0.95] uppercase text-[40px] sm:text-5xl">
				{title}
			</h1>
			{children}
		</header>
	);
}

export function SettingsSection({
	title,
	tone,
	label,
	children,
}: {
	title: string;
	tone?: "danger";
	label?: string;
	children: ReactNode;
}) {
	return (
		<section
			aria-label={label}
			className="grid gap-4 py-6 border-b border-hair sm:grid-cols-[180px_1fr] sm:gap-8"
		>
			<h2
				className={cn(
					"font-display font-medium tracking-[0.14em] uppercase text-[13px]",
					tone === "danger" ? "text-red-500" : "text-muted-foreground",
				)}
			>
				{title}
			</h2>
			<div className="min-w-0 space-y-4 text-[14.5px]">{children}</div>
		</section>
	);
}

export function SettingsLinks({ children }: { children: ReactNode }) {
	return (
		<ul className="border-y border-hair divide-y divide-hair [&_a]:flex [&_a]:items-center [&_a]:justify-between [&_a]:gap-4 [&_a]:py-3 [&_a]:transition-colors [&_a:hover]:text-primary">
			{children}
		</ul>
	);
}

export function Chevron() {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 16 16"
			className="size-4 shrink-0 text-muted-foreground"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.25}
		>
			<path d="M6 3.5 10.5 8 6 12.5" />
		</svg>
	);
}

export function Status({ on, children }: { on: boolean; children: ReactNode }) {
	return (
		<p
			className={cn(
				"flex items-center gap-2.5 [&_svg]:size-4 [&_svg]:shrink-0",
				!on && "text-muted-foreground [&_svg]:grayscale",
			)}
		>
			{children}
		</p>
	);
}

export const fieldClass =
	"block w-full rounded-md border border-hair bg-transparent px-3 text-[14.5px] transition-colors focus-visible:outline-none focus-visible:border-primary disabled:opacity-60";

export const labelClass =
	"block font-label font-medium tracking-[0.16em] uppercase text-[11.5px] text-muted-foreground";

export function PostStatusLabel({
	published,
	children,
}: {
	published: boolean;
	children: ReactNode;
}) {
	return (
		<p className="flex items-center gap-2 font-label font-medium tracking-[0.16em] uppercase text-[11.5px] text-muted-foreground">
			<span
				aria-hidden="true"
				className={cn(
					"size-1.5 rounded-full",
					published ? "bg-primary" : "border border-muted-foreground",
				)}
			/>
			<span>{children}</span>
		</p>
	);
}
