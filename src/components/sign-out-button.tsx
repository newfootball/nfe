import type { QueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { signOut } from "../lib/auth";
import { clearIdentityCache } from "../lib/auth-cache";
import { authMessages } from "../lib/auth-messages";
import type { Locale } from "../lib/messages";
import { forgetPush } from "../lib/notification";
import { browserPushSubscription, releasePushDevice } from "../lib/push-device";
import { Button } from "./ui/button";

export function SignOutButton({
	locale,
	queryClient,
}: {
	locale: Locale;
	queryClient: QueryClient;
}) {
	const router = useRouter();
	const t = authMessages[locale];
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState("");
	return (
		<div className="flex flex-col items-start gap-2">
			<Button
				type="button"
				variant="outline"
				disabled={busy}
				onClick={async () => {
					setBusy(true);
					setNotice("");
					try {
						await releasePushDevice({
							subscription: browserPushSubscription,
							forget: (endpoint) => forgetPush({ data: { endpoint } }),
						});
						const result = await signOut();
						if (!result.ok) {
							setNotice(t.errors[result.error]);
							return;
						}
						await clearIdentityCache(queryClient);
						await router.invalidate();
						await router.navigate({
							to: "/$locale/sign-in",
							params: { locale },
							search: { returnTo: "" },
						});
					} catch {
						setNotice(t.errors.unavailable);
					} finally {
						setBusy(false);
					}
				}}
			>
				{t.signOut}
			</Button>
			{notice && (
				<p role="status" className="text-[13px] text-red-500">
					{notice}
				</p>
			)}
		</div>
	);
}
