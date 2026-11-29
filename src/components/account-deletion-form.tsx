import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
	deleteOwnAccount,
	recoverAccountDeletion,
} from "../lib/account-deletion";
import { accountDeletionMessages } from "../lib/account-deletion-messages";
import { clearIdentityCache } from "../lib/auth-cache";
import { Field } from "./auth-shell";
import { SettingsSection } from "./settings";
import { Button } from "./ui/button";

export function AccountDeletionForm({
	locale,
	hasPassword,
}: {
	locale: "fr" | "en";
	hasPassword: boolean;
}) {
	const t = accountDeletionMessages[locale];
	const queryClient = useQueryClient();
	const [confirmed, setConfirmed] = useState(false);
	const [password, setPassword] = useState("");
	const [requestId, setRequestId] = useState<string>();
	const mutation = useMutation({
		retry: false,
		mutationFn: async (id: string) => {
			const result = await deleteOwnAccount({
				data: {
					requestId: id,
					confirmation: "DELETE_ALL_SENT_RECEIVED",
					...(hasPassword ? { password } : {}),
				},
			});
			if (!result.ok)
				throw new Error(
					result.error === "credentials" ? "credentials" : "unavailable",
				);
			return result.value;
		},
		onSuccess: async () => {
			await clearIdentityCache(queryClient);
			// A full navigation also discards private Router loader data.
			window.location.replace(`/${locale}/sign-in?notice=account-deletion`);
		},
	});
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				if (!confirmed || mutation.isPending || (hasPassword && !password))
					return;
				const id = requestId ?? crypto.randomUUID();
				setRequestId(id);
				mutation.mutate(id);
			}}
		>
			<SettingsSection title={t.title} tone="danger">
				<p className="leading-relaxed text-muted-foreground">{t.description}</p>
				<label className="flex items-start gap-3 text-[14px]">
					<input
						type="checkbox"
						required
						className="mt-1 accent-red-600"
						checked={confirmed}
						disabled={mutation.isPending}
						onChange={(event) => setConfirmed(event.target.checked)}
					/>
					{t.confirmation}
				</label>
				{hasPassword ? (
					<div className="max-w-sm">
						<Field
							locale={locale}
							label={t.password}
							name="deletion-password"
							type="password"
							autoComplete="current-password"
							required
							maxLength={256}
							value={password}
							disabled={mutation.isPending}
							onChange={(event) => {
								setPassword(event.target.value);
								mutation.reset();
							}}
						/>
					</div>
				) : (
					<p className="leading-relaxed text-[13px] text-muted-foreground">
						{t.googleReauth}
					</p>
				)}
				{mutation.isError && (
					<p role="alert" className="text-red-500">
						{mutation.error.message === "credentials"
							? hasPassword
								? t.wrongPassword
								: t.staleSession
							: t.error}
					</p>
				)}
				<Button
					type="submit"
					variant="destructive"
					disabled={
						!confirmed || mutation.isPending || (hasPassword && !password)
					}
				>
					{mutation.isPending ? t.pending : t.submit}
				</Button>
			</SettingsSection>
		</form>
	);
}

export function AccountDeletionRecovery({ locale }: { locale: "fr" | "en" }) {
	const t = accountDeletionMessages[locale];
	const [operationId, setOperationId] = useState("");
	const mutation = useMutation({
		retry: false,
		mutationFn: async () => {
			const result = await recoverAccountDeletion({ data: { operationId } });
			if (!result.ok) throw new Error("Recovery unavailable");
			return result.value;
		},
	});
	return (
		<form
			className="space-y-3 rounded border p-4"
			onSubmit={(event) => {
				event.preventDefault();
				mutation.mutate();
			}}
		>
			<h2 className="text-lg font-semibold">{t.recovery}</h2>
			<label className="block">
				{t.operation}
				<input
					className="block w-full max-w-lg rounded border p-2 bg-background"
					required
					maxLength={36}
					value={operationId}
					onChange={(event) => {
						setOperationId(event.target.value);
						mutation.reset();
					}}
				/>
			</label>
			<Button disabled={mutation.isPending} type="submit">
				{t.resume}
			</Button>
			{mutation.isError && <p role="alert">{t.error}</p>}
			{mutation.isSuccess && (
				<p role="status">{mutation.data.done ? t.done : t.resumed}</p>
			)}
		</form>
	);
}
