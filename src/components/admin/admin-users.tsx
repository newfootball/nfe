import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { Locale } from "../../lib/messages";
import type { AdminUserDTO } from "../../lib/moderation-contract";
import { profileMessages } from "../../lib/profile-messages";
import { fieldClass } from "../settings";
import { Button } from "../ui/button";
import { Badge, day, mono, Row, type T } from "./admin-ui";

export function UserRow({
	u,
	locale,
	t,
	busy,
	types,
	onRetype,
	onSuspend,
	onReinstate,
}: {
	u: AdminUserDTO;
	locale: Locale;
	t: T;
	busy: boolean;
	types: readonly string[];
	onRetype: (userType: string) => void;
	onSuspend: (reason: string, endsAt: string | null) => void;
	onReinstate: () => void;
}) {
	const p = profileMessages[locale];
	const label = (v: string) => p.types[v as keyof typeof p.types] ?? v;
	return (
		<Row
			title={
				u.isOnboarded ? (
					<Link
						to="/$locale/user/$id"
						params={{ locale, id: u.id }}
						className="hover:text-primary"
					>
						{u.name ?? u.id}
					</Link>
				) : (
					(u.name ?? u.id)
				)
			}
			meta={
				<>
					<p className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Badge hot={u.isOnboarded}>
							{u.isOnboarded ? label(u.userType) : t.incomplete}
						</Badge>
						<span>
							{t.joined} {day(u.createdAt, locale)}
						</span>
						{u.suspension && (
							<Badge hot>
								{t.suspended}{" "}
								{u.suspension.endsAt
									? `${t.suspendedUntil} ${day(u.suspension.endsAt, locale)}`
									: t.suspendedIndefinitely}
							</Badge>
						)}
					</p>
					<p className={mono}>{u.id}</p>
				</>
			}
			aside={
				<>
					{u.isOnboarded && !u.suspension && (
						<RoleSelect
							u={u}
							busy={busy}
							types={types}
							label={label}
							roleLabel={p.roleLabel}
							onRetype={onRetype}
						/>
					)}
					{u.suspension ? (
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onClick={onReinstate}
						>
							{t.reinstate}
						</Button>
					) : (
						<SuspendForm t={t} busy={busy} onSuspend={onSuspend} />
					)}
				</>
			}
		>
			{u.suspension && (
				<p className="border-l-2 border-hair pl-3 whitespace-pre-wrap text-[14px]">
					{u.suspension.reason}
				</p>
			)}
		</Row>
	);
}

export function RoleSelect({
	u,
	busy,
	types,
	label,
	roleLabel,
	onRetype,
}: {
	u: AdminUserDTO;
	busy: boolean;
	types: readonly string[];
	label: (v: string) => string;
	roleLabel: string;
	onRetype: (userType: string) => void;
}) {
	return (
		<label className="flex items-center gap-2 text-[13px]">
			<span className="text-muted-foreground">{roleLabel}</span>
			<select
				className="h-8 rounded-md border border-hair px-2 bg-background"
				value={u.userType}
				disabled={busy}
				onChange={(e) => onRetype(e.target.value)}
			>
				{types.map((v) => (
					<option key={v} value={v}>
						{label(v)}
					</option>
				))}
			</select>
		</label>
	);
}

export function SuspendForm({
	t,
	busy,
	onSuspend,
}: {
	t: T;
	busy: boolean;
	onSuspend: (reason: string, endsAt: string | null) => void;
}) {
	const [open, setOpen] = useState(false),
		[reason, setReason] = useState(""),
		[until, setUntil] = useState(""),
		id = useId();
	if (!open)
		return (
			<Button
				size="sm"
				variant="destructive"
				disabled={busy}
				onClick={() => setOpen(true)}
			>
				{t.suspend}
			</Button>
		);
	return (
		<form
			className="space-y-2 w-full text-[13px] sm:w-72"
			onSubmit={(e) => {
				e.preventDefault();
				onSuspend(
					reason.trim(),
					until ? new Date(`${until}T00:00:00.000Z`).toISOString() : null,
				);
			}}
		>
			<label htmlFor={`${id}-reason`} className="block text-muted-foreground">
				{t.suspendReason}
			</label>
			<textarea
				id={`${id}-reason`}
				className={`${fieldClass} min-h-16 text-foreground`}
				required
				minLength={3}
				maxLength={500}
				value={reason}
				onChange={(e) => setReason(e.target.value)}
			/>
			<label htmlFor={`${id}-until`} className="block text-muted-foreground">
				{t.suspendUntil}
			</label>
			<input
				id={`${id}-until`}
				type="date"
				className={`${fieldClass} h-9 text-foreground`}
				value={until}
				onChange={(e) => setUntil(e.target.value)}
			/>
			<div className="flex gap-2">
				<Button
					type="submit"
					size="sm"
					variant="destructive"
					disabled={busy || reason.trim().length < 3}
				>
					{t.suspendConfirm}
				</Button>
				<Button
					type="button"
					size="sm"
					variant="outline"
					onClick={() => setOpen(false)}
				>
					{t.cancel}
				</Button>
			</div>
		</form>
	);
}
