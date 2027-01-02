import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { setPreferredLocale } from "../../lib/locale";
import type { Locale } from "../../lib/messages";
import { initProfile, saveOnboarding } from "../../lib/profile";
import type { OwnProfile } from "../../lib/profile.server";
import { GENDERS, POSITIONS, USER_TYPES } from "../../lib/profile-contract";
import type { Onboarding } from "../../lib/profile-input";
import { positionMessages, profileMessages } from "../../lib/profile-messages";
import { latestBirthDate, MIN_AGE } from "../../lib/profile-visibility";
import { CityField, readPlace } from "../geo/city-field";
import { Icon } from "../home/icon";
import { Button } from "../ui/button";

type UserType = Onboarding["userType"];
const input =
	"block w-full rounded-md border border-hair bg-background px-3 py-2.5 text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring";
const label =
	"font-label text-[12px] tracking-[0.16em] uppercase text-muted-foreground";
const chip =
	"relative cursor-pointer rounded-full border border-hair px-3 py-1.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring";

function Field({
	name,
	text,
	kind = "text",
	required = false,
	maxLength = 255,
	defaultValue,
	hint,
}: {
	name: string;
	text: string;
	kind?: string;
	required?: boolean;
	maxLength?: number;
	defaultValue?: string;
	hint?: string;
}) {
	return (
		<div className="space-y-1.5">
			<label className="block space-y-1.5">
				<span className={label}>{text}</span>
				<input
					className={input}
					name={name}
					type={kind}
					required={required}
					maxLength={maxLength}
					defaultValue={defaultValue}
					min={kind === "number" ? 1 : undefined}
					max={
						kind === "date"
							? latestBirthDate()
							: kind === "number"
								? 2147483647
								: undefined
					}
					aria-describedby={hint ? `${name}-hint` : undefined}
				/>
			</label>
			{hint && (
				<p id={`${name}-hint`} className="text-sm text-muted-foreground">
					{hint}
				</p>
			)}
		</div>
	);
}

function Group({ title, children }: { title: string; children: ReactNode }) {
	return (
		<fieldset className="space-y-4 border-t border-hair pt-5">
			<legend className="float-left w-full mb-4 font-display font-medium tracking-[0.14em] uppercase text-[13px]">
				{title}
			</legend>
			{children}
		</fieldset>
	);
}

export function OnboardingForm({
	own,
	locale,
}: {
	own: OwnProfile;
	locale: Locale;
}) {
	const router = useRouter();
	const t = profileMessages[locale];
	const [step, setStep] = useState<1 | 2>(1);
	const [type, setType] = useState<UserType>("USER");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	async function choose(role: UserType) {
		setError("");
		setType(role);
		if (own.initialized) return setStep(2);
		setBusy(true);
		try {
			const r = await initProfile({ data: {} });
			if (!r.ok) return setError(t.errors[r.error]);
			await router.invalidate();
			setStep(2);
		} catch {
			setError(t.errors.unavailable);
		} finally {
			setBusy(false);
		}
	}

	async function finish(form: HTMLFormElement) {
		setBusy(true);
		setError("");
		const f = new FormData(form);
		const str = (key: string) => String(f.get(key) ?? "");
		const place = readPlace(f);
		const common = {
			name: str("name"),
			city: place?.label ?? "",
			biography: str("biography"),
			place,
		};
		const data =
			type === "USER"
				? { ...common, userType: type }
				: type === "PLAYER"
					? {
							...common,
							userType: type,
							birthDate: str("birthDate"),
							gender: str("gender"),
							position: f.getAll("position"),
							foot: str("foot"),
							license: str("license"),
						}
					: type === "CLUB"
						? {
								...common,
								userType: type,
								clubName: str("clubName"),
								clubSize: Number(str("clubSize")),
								clubPosition: str("clubPosition"),
							}
						: {
								...common,
								userType: type,
								birthDate: str("birthDate"),
								clubName: str("clubName"),
							};
		try {
			const result = await saveOnboarding({ data });
			if (!result.ok) return setError(t.errors[result.error]);
			const preferred = str("locale");
			if (preferred === "fr" || preferred === "en") {
				const saved = await setPreferredLocale({
					data: { locale: preferred },
				});
				if (!saved.ok) {
					setError(
						t.errors[
							saved.error === "credentials" ? "unauthorized" : saved.error
						],
					);
					await router.invalidate();
					return;
				}
			}
			await router.invalidate();
			await router.navigate({ to: "/$locale/profile", params: { locale } });
		} catch {
			setError(t.errors.unavailable);
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className="space-y-6 pb-10">
			<header className="space-y-2">
				<p className={label}>
					{t.step} <span className="font-display tabular-nums">0{step}</span> /
					02
				</p>
				<div aria-hidden="true" className="grid grid-cols-2 gap-1.5">
					<span className="h-0.5 rounded-full bg-primary" />
					<span
						className={`h-0.5 rounded-full ${step === 2 ? "bg-primary" : "bg-hair"}`}
					/>
				</div>
				<h1 className="pt-2 font-oswald text-3xl font-bold tracking-wide uppercase">
					{step === 1 ? t.onboarding : t.types[type]}
				</h1>
				<p className="text-sm text-muted-foreground">
					{step === 1 ? t.roleLocked : t.privateNotice}
				</p>
			</header>

			{step === 1 ? (
				<section aria-labelledby="choose-role" className="space-y-6">
					<h2
						id="choose-role"
						className="font-display font-medium tracking-[0.14em] uppercase text-[13px]"
					>
						{t.chooseRole}
					</h2>
					<ul className="divide-y divide-hair border-y border-hair">
						{USER_TYPES.map((v, i) => (
							<li key={v}>
								<button
									type="button"
									disabled={busy}
									onClick={() => void choose(v)}
									aria-label={t.types[v]}
									aria-describedby={`role-${v}`}
									className="flex items-center gap-4 w-full py-3.5 pl-4 pr-2 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-ring hover:bg-muted/40 disabled:opacity-60"
								>
									<span
										aria-hidden="true"
										className="w-6 font-display text-lg text-muted-foreground tabular-nums"
									>
										{String(i + 1).padStart(2, "0")}
									</span>
									<span className="flex-1 min-w-0">
										<span className="block font-medium">{t.types[v]}</span>
										<span
											id={`role-${v}`}
											className="block text-sm text-muted-foreground"
										>
											{t.roleHints[v]}
										</span>
									</span>
									<Icon
										name="arrow"
										className="shrink-0 size-4 text-muted-foreground"
									/>
								</button>
							</li>
						))}
					</ul>
					{error && (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					)}
				</section>
			) : (
				<form
					className="space-y-8"
					onSubmit={(e) => {
						e.preventDefault();
						void finish(e.currentTarget);
					}}
				>
					<Group title={t.identity}>
						<Field
							name="name"
							text={t.name}
							required
							maxLength={128}
							defaultValue={own.profile?.name ?? own.accountName}
						/>
						<CityField
							locale={locale}
							label={t.city}
							labelClassName={label}
							inputClassName={input}
							required
						/>
						<label className="block space-y-1.5">
							<span className={label}>{t.biography}</span>
							<textarea
								className={`${input} min-h-24`}
								name="biography"
								maxLength={65535}
							/>
						</label>
						{type !== "USER" && type !== "CLUB" && (
							<Field
								name="birthDate"
								text={t.birthDate}
								kind="date"
								required
								hint={t.minimumAge(MIN_AGE)}
							/>
						)}
					</Group>

					{type === "PLAYER" && (
						<Group title={t.pitch}>
							<fieldset className="space-y-2">
								<legend className={`${label} mb-2`}>{t.gender}</legend>
								<div className="flex flex-wrap gap-2">
									{GENDERS.map((v) => (
										<label key={v} className={chip}>
											<input
												type="radio"
												name="gender"
												value={v}
												required
												className="absolute inset-0 opacity-0 cursor-pointer"
											/>
											{t.genders[v]}
										</label>
									))}
								</div>
							</fieldset>
							<fieldset className="space-y-2">
								<legend className={`${label} mb-2`}>{t.position}</legend>
								<div className="flex flex-wrap gap-2">
									{POSITIONS.map((v) => (
										<label key={v} className={chip}>
											<input
												type="checkbox"
												name="position"
												value={v}
												className="absolute inset-0 opacity-0 cursor-pointer"
											/>
											{positionMessages[locale][v]}
										</label>
									))}
								</div>
							</fieldset>
							<fieldset className="space-y-2">
								<legend className={`${label} mb-2`}>{t.foot}</legend>
								<div className="flex flex-wrap gap-2">
									{(["LEFT", "RIGHT", "BOTH"] as const).map((v) => (
										<label key={v} className={chip}>
											<input
												type="radio"
												name="foot"
												value={v}
												required
												defaultChecked={v === "RIGHT"}
												className="absolute inset-0 opacity-0 cursor-pointer"
											/>
											{t.feet[v]}
										</label>
									))}
								</div>
							</fieldset>
							<Field name="license" text={t.license} />
						</Group>
					)}

					{(type === "COACH" || type === "RECRUITER" || type === "CLUB") && (
						<Group title={t.clubSection}>
							<Field name="clubName" text={t.clubName} required />
							{type === "CLUB" && (
								<div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
									<Field
										name="clubSize"
										text={t.clubSize}
										kind="number"
										required
									/>
									<Field name="clubPosition" text={t.clubPosition} required />
								</div>
							)}
						</Group>
					)}

					<Group title={t.settings}>
						<label className="block space-y-1.5">
							<span className={label}>{t.locale}</span>
							<select className={input} name="locale" defaultValue={locale}>
								<option value="fr">Français</option>
								<option value="en">English</option>
							</select>
						</label>
						<p className="text-sm text-muted-foreground">
							{t.email} · <span className="text-foreground">{own.email}</span>
						</p>
					</Group>

					{error && (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					)}
					<div className="flex items-center gap-3 border-t border-hair pt-5">
						<Button
							type="button"
							variant="outline"
							disabled={busy}
							onClick={() => setStep(1)}
						>
							{t.back}
						</Button>
						<Button disabled={busy} type="submit">
							{t.finish}
						</Button>
					</div>
				</form>
			)}
		</section>
	);
}
