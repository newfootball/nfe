import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Locale } from "../../lib/messages";
import type { ProfileTab } from "../../lib/profile-contract";
import { profileMessages } from "../../lib/profile-messages";

export const inputClass =
	"block w-full rounded-md border border-hair bg-background px-3 py-2.5 text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring read-only:cursor-default read-only:bg-muted/40 read-only:text-muted-foreground";
export const labelClass = "text-sm font-medium";
export const chip =
	"relative cursor-pointer rounded-full border border-hair px-3 py-1.5 text-sm transition-colors hover:border-foreground has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring";

export type Tab = ProfileTab;

export function Panel({
	id,
	active,
	children,
}: {
	id: Tab;
	active: Tab;
	children: ReactNode;
}) {
	return (
		<div
			role="tabpanel"
			id={`panel-${id}`}
			aria-labelledby={`tab-${id}`}
			data-tab={id}
			hidden={active !== id}
			className="space-y-4"
		>
			{children}
		</div>
	);
}

export function ChipGroup({
	legend,
	name,
	options,
	checked,
}: {
	legend: string;
	name: string;
	options: [value: string, label: string][];
	checked?: readonly string[];
}) {
	return (
		<fieldset className="space-y-2">
			<legend className={`${labelClass} mb-2`}>{legend}</legend>
			<div className="flex flex-wrap gap-2">
				{options.map(([v, label]) => (
					<label key={v} className={chip}>
						<input
							type="checkbox"
							name={name}
							value={v}
							defaultChecked={checked?.includes(v)}
							className="absolute inset-0 opacity-0 cursor-pointer"
						/>
						{label}
					</label>
				))}
			</div>
		</fieldset>
	);
}
export function SettingsPanel({
	active,
	locale,
	email,
}: {
	active: Tab;
	locale: Locale;
	email: string;
}) {
	const t = profileMessages[locale];
	return (
		<Panel id="settings" active={active}>
			<label className="block space-y-1.5">
				<span className={labelClass}>{t.locale}</span>
				<select className={inputClass} name="locale" defaultValue={locale}>
					<option value="fr">Français</option>
					<option value="en">English</option>
				</select>
			</label>
			<label className="block space-y-1.5">
				<span className={labelClass}>{t.email}</span>
				<input className={inputClass} type="email" value={email} readOnly />
			</label>
			<p className="text-sm text-muted-foreground">
				{t.emailReadonly}{" "}
				<Link
					className="underline text-foreground underline-offset-4"
					to="/$locale/profile/account-security"
					params={{ locale }}
				>
					{t.security}
				</Link>
			</p>
		</Panel>
	);
}
