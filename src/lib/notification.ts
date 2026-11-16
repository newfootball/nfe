import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import {
	deleteNotifications,
	markNotifications,
	readNotificationPreferences,
	readNotifications,
	readUnreadCount,
	writeNotificationPreferences,
} from "./notification.server";
import {
	validateNotificationDelete,
	validateNotificationMark,
	validateNotificationPage,
	validateNotificationPreferences,
	validateNotificationViewer,
} from "./notification-input";
import {
	deletePushSubscription,
	forgetPushDevice,
	savePushSubscription,
} from "./notification-push.server";
import {
	validatePushForget,
	validatePushSubscribe,
	validatePushUnsubscribe,
} from "./push-input";

const getNotifications = createServerFn({ method: "GET" })
	.validator(validateNotificationPage)
	.handler(({ data }) => readNotifications(data));
export const setNotificationsRead = createServerFn({ method: "POST" })
	.validator(validateNotificationMark)
	.handler(({ data }) => markNotifications(data));
const getUnreadNotifications = createServerFn({ method: "GET" })
	.validator(validateNotificationViewer)
	.handler(({ data }) => readUnreadCount(data));
export const removeNotifications = createServerFn({ method: "POST" })
	.validator(validateNotificationDelete)
	.handler(({ data }) => deleteNotifications(data));
const getNotificationPreferences = createServerFn({ method: "GET" })
	.validator(validateNotificationViewer)
	.handler(({ data }) => readNotificationPreferences(data));
export const setNotificationPreferences = createServerFn({ method: "POST" })
	.validator(validateNotificationPreferences)
	.handler(({ data }) => writeNotificationPreferences(data));
export const subscribePush = createServerFn({ method: "POST" })
	.validator(validatePushSubscribe)
	.handler(({ data }) => savePushSubscription(data));
export const unsubscribePush = createServerFn({ method: "POST" })
	.validator(validatePushUnsubscribe)
	.handler(({ data }) => deletePushSubscription(data));
export const forgetPush = createServerFn({ method: "POST" })
	.validator(validatePushForget)
	.handler(({ data }) => forgetPushDevice(data));
export const notificationOptions = (viewerId: string) =>
	infiniteQueryOptions({
		queryKey: ["notifications", viewerId],
		initialPageParam: null as string | null,
		queryFn: async ({ pageParam, signal }) => {
			const r = await getNotifications({
				data: { viewerId, cursor: pageParam },
				signal,
			});
			signal.throwIfAborted();
			if (!r.ok) throw new Error(r.error);
			if (r.value.viewerId !== viewerId) throw new Error("forbidden");
			return r.value;
		},
		getNextPageParam: (p) => p.nextCursor,
		staleTime: 0,
		gcTime: 0,
		retry: false,
	});
export const unreadNotificationOptions = (viewerId: string) =>
	queryOptions({
		queryKey: ["notifications-unread", viewerId],
		queryFn: async ({ signal }) => {
			const r = await getUnreadNotifications({ data: { viewerId }, signal });
			if (!r.ok) throw new Error(r.error);
			if (r.value.viewerId !== viewerId) throw new Error("forbidden");
			return r.value.unread;
		},
		refetchInterval: 60_000,
		refetchOnWindowFocus: true,
		staleTime: 15_000,
		retry: false,
	});
export const notificationPreferencesOptions = (viewerId: string) =>
	queryOptions({
		queryKey: ["notification-preferences", viewerId],
		queryFn: async ({ signal }) => {
			const r = await getNotificationPreferences({
				data: { viewerId },
				signal,
			});
			if (!r.ok) throw new Error(r.error);
			if (r.value.viewerId !== viewerId) throw new Error("forbidden");
			return r.value;
		},
		staleTime: 0,
		retry: false,
	});
