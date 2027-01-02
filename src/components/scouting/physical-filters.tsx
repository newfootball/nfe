import { useState } from "react";
import type { Locale } from "../../lib/messages";
import {
	CONTRACTS,
	GENDERS,
	HEIGHT_CM,
	WEIGHT_KG,
} from "../../lib/profile-contract";
import { profileMessages } from "../../lib/profile-messages";
import {
	hasPhysicalFilter,
	type PhysicalFilters,
} from "../../lib/scouting-input";
import { scoutingMessages } from "../../lib/scouting-messages";

export const filterControl =
	"w-full h-10 rounded-md border border-hair bg-transparent px-3 text-[14px] outline-none focus:border-primary";
const STEP = 5;
// A value from an edited link that is off the steps still shows.
function steps(range: { min: number; max: number }, current?: number) {
	const values = new Set(current === undefined ? [] : [current]);
	for (let v = range.min; v <= range.max; v += STEP) values.add(v);
	return [...values].sort((a, b) => a - b);
}

export function PhysicalFilterFields({
	locale,
	value,
	onChange,
}: {
	locale: Locale;
	value: PhysicalFilters;
	onChange: (patch: PhysicalFilters) => void;
}) {
	const t = scoutingMessages[locale],
		pm = profileMessages[locale];
	const [initiallyOpen] = useState(() => hasPhysicalFilter(value));
	const select = (
		label: string,
		current: string | number | undefined,
		options: [value: string | number, label: string][],
		change: (picked: string) => void,
	) => (
		<label className="block text-[12px] text-muted-foreground">
			{label}
			<select
				className={`${filterControl} mt-1 text-foreground`}
				value={current ?? ""}
				onChange={(e) => change(e.target.value)}
			>
				<option value="">{t.any}</option>
				{options.map(([v, text]) => (
					<option key={v} value={v}>
						{text}
					</option>
				))}
			</select>
		</label>
	);
	const bound = (
		key: "minSize" | "maxSize" | "minWeight" | "maxWeight",
		range: { min: number; max: number },
		unit: (v: number) => string,
	) =>
		select(
			t[key],
			value[key],
			steps(range, value[key]).map((v) => [v, unit(v)]),
			(v) => onChange({ [key]: v ? Number(v) : undefined }),
		);
	return (
		<details open={initiallyOpen} className="rounded-md border border-hair">
			<summary className="px-3 py-2.5 font-medium text-[13px] cursor-pointer focus-visible:outline-2 focus-visible:outline-ring">
				{t.physical}
			</summary>
			<div className="space-y-3 px-3 pb-3">
				<p className="text-[12px] text-muted-foreground">{t.physicalHint}</p>
				<div className="grid grid-cols-2 gap-3">
					{bound("minSize", HEIGHT_CM, t.cm)}
					{bound("maxSize", HEIGHT_CM, t.cm)}
					{bound("minWeight", WEIGHT_KG, t.kg)}
					{bound("maxWeight", WEIGHT_KG, t.kg)}
					{select(
						pm.gender,
						value.gender,
						GENDERS.map((v) => [v, pm.genders[v]]),
						(v) => onChange({ gender: GENDERS.find((g) => g === v) }),
					)}
					{select(
						pm.contract,
						value.contract,
						CONTRACTS.map((v) => [v, pm.contracts[v]]),
						(v) => onChange({ contract: CONTRACTS.find((c) => c === v) }),
					)}
					{select(
						t.licensed,
						value.licensed === undefined ? undefined : String(value.licensed),
						[
							["true", t.yes],
							["false", t.no],
						],
						(v) => onChange({ licensed: v ? v === "true" : undefined }),
					)}
				</div>
			</div>
		</details>
	);
}
