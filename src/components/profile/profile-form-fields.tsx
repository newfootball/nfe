import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Locale } from "../../lib/messages";
import type { OwnProfile } from "../../lib/profile.server";
import {
	CONTRACTS,
	type Contract,
	GENDERS,
	type Gender,
	HEIGHT_CM,
	type ProfileTab,
	WEIGHT_KG,
} from "../../lib/profile-contract";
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

const isContract = (value: string | null): value is Contract =>
	(CONTRACTS as readonly (string | null)[]).includes(value);
// An imported contract outside the list is kept until the player picks a value.
export function readPhysical(f: FormData, storedContract: string | null) {
	const text = (key: string) => String(f.get(key) ?? "");
	const number = (key: string) => (text(key) ? Number(text(key)) : null);
	const contract = text("contract") || null;
	return {
		size: number("size"),
		weight: number("weight"),
		gender: (text("gender") || null) as Gender | null,
		contract: isContract(contract)
			? contract
			: storedContract && !isContract(storedContract)
				? undefined
				: null,
	};
}
export function PhysicalFields({
	locale,
	details,
}: {
	locale: Locale;
	details: OwnProfile["details"];
}) {
	const t = profileMessages[locale];
	const number = (
		name: "size" | "weight",
		range: { min: number; max: number },
	) => (
		<label className="block space-y-1.5">
			<span className={labelClass}>{t[name]}</span>
			<input
				className={inputClass}
				name={name}
				type="number"
				inputMode="numeric"
				min={range.min}
				max={range.max}
				defaultValue={details?.[name] ?? ""}
			/>
		</label>
	);
	const select = (
		name: "gender" | "contract",
		value: string | null | undefined,
		options: [value: string, label: string][],
	) => (
		<label className="block space-y-1.5">
			<span className={labelClass}>{t[name]}</span>
			<select className={inputClass} name={name} defaultValue={value ?? ""}>
				<option value="">{t.noLevel}</option>
				{options.map(([v, text]) => (
					<option key={v} value={v}>
						{text}
					</option>
				))}
			</select>
		</label>
	);
	const contract = details?.contract ?? null;
	return (
		<>
			<div className="grid gap-4 sm:grid-cols-2">
				{number("size", HEIGHT_CM)}
				{number("weight", WEIGHT_KG)}
				{select(
					"gender",
					details?.gender,
					GENDERS.map((v) => [v, t.genders[v]]),
				)}
				{select(
					"contract",
					isContract(contract) ? contract : null,
					CONTRACTS.map((v) => [v, t.contracts[v]]),
				)}
			</div>
			<div className="space-y-2">
				<label className={`${chip} inline-block`}>
					<input
						type="checkbox"
						name="scoutVisible"
						defaultChecked={details?.scoutVisible}
						aria-describedby="scout-visible-hint"
						className="absolute inset-0 opacity-0 cursor-pointer"
					/>
					{t.scoutVisible}
				</label>
				<p id="scout-visible-hint" className="text-sm text-muted-foreground">
					{t.scoutVisibleHint}
				</p>
			</div>
		</>
	);
}
