import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { getSession } from "../lib/auth";
import type { Locale } from "../lib/messages";
import { unreadNotificationOptions } from "../lib/notification";
import { notificationMessages } from "../lib/notification-messages";
import { Icon } from "./home/icon";
export function NotificationBell({ locale }: { locale: Locale }) {
	const session = useQuery({
		queryKey: ["notification-session"],
		queryFn: async ({ signal }) => {
			const r = await getSession({ signal });
			signal.throwIfAborted();
			return r.ok ? r.value : null;
		},
		staleTime: 0,
		gcTime: 0,
		retry: false,
	});
	const viewerId = session.data?.id;
	const query = useQuery({
		...unreadNotificationOptions(viewerId ?? "anonymous"),
		enabled: !!viewerId,
	});
	if (!viewerId) return null;
	const t = notificationMessages[locale],
		unread = query.data ?? 0;
	return (
		<Link
			to="/$locale/notifications"
			params={{ locale }}
			aria-label={
				query.data !== undefined
					? `${t.title}, ${t.unread}: ${unread}`
					: t.title
			}
			className="relative text-foreground/80 transition-colors hover:text-foreground"
		>
			<Icon name="bell" className="size-[22px]" />
			{unread > 0 && (
				<span
					aria-hidden="true"
					data-testid="notification-bell-count"
					className="absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-label text-[10px] leading-none text-primary-foreground tabular-nums shadow-[0_0_0_1.5px_var(--background)]"
				>
					{unread > 9 ? "9+" : unread}
				</span>
			)}
		</Link>
	);
}
