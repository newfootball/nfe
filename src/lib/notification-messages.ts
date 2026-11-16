import type { Locale } from "./messages";
import type { Notification, NotificationType } from "./notification-contract";
export const notificationMessages = {
	fr: {
		title: "Notifications",
		empty: "Aucune notification",
		error: "Impossible de charger les notifications",
		more: "Voir plus",
		mark: "Marquer comme lue",
		all: "Tout marquer comme lu",
		unknown: "Quelqu’un",
		unavailable: "Cible indisponible",
		unread: "Non lues",
		earlier: "Plus anciennes",
		open: "Ouvrir",
		remove: "Supprimer la notification",
		clearRead: "Effacer les lues",
		refresh: "Actualiser",
		emptyHint:
			"Les mentions j’aime, commentaires, abonnements, messages et décisions de modération apparaîtront ici.",
		preferences: "Préférences",
		preferencesHint:
			"Choisissez les notifications que vous souhaitez recevoir.",
		preferencesUnavailable: "Préférences bientôt disponibles.",
		preferencesSaved: "Préférences enregistrées",
		inApp: "Dans l’app",
		push: "Push",
		pushTitle: "Notifications push",
		pushHint:
			"Recevez les notifications sur cet appareil, même quand NFE est fermé. Les décisions de modération sont toujours envoyées.",
		pushEnable: "Activer sur cet appareil",
		pushDisable: "Désactiver sur cet appareil",
		pushOn: "Activées sur cet appareil",
		pushUnsupported:
			"Ce navigateur ne prend pas en charge les notifications push.",
		pushDenied:
			"Les notifications sont bloquées pour ce site dans les réglages du navigateur.",
		pushUnavailable: "Notifications push bientôt disponibles.",
		pushError: "Impossible de modifier les notifications push",
		types: {
			LIKE: "J’aime sur vos publications",
			COMMENT: "Commentaires sur vos publications",
			FOLLOW: "Nouveaux abonnés",
			MESSAGE: "Messages privés",
		},
	},
	en: {
		title: "Notifications",
		empty: "No notifications",
		error: "Unable to load notifications",
		more: "Load more",
		mark: "Mark as read",
		all: "Mark all as read",
		unknown: "Someone",
		unavailable: "Target unavailable",
		unread: "Unread",
		earlier: "Earlier",
		open: "Open",
		remove: "Delete notification",
		clearRead: "Clear read",
		refresh: "Refresh",
		emptyHint:
			"Likes, comments, follows, messages and moderation decisions will show up here.",
		preferences: "Preferences",
		preferencesHint: "Choose which notifications you want to receive.",
		preferencesUnavailable: "Preferences coming soon.",
		preferencesSaved: "Preferences saved",
		inApp: "In-app",
		push: "Push",
		pushTitle: "Push notifications",
		pushHint:
			"Get notifications on this device, even when NFE is closed. Moderation decisions are always sent.",
		pushEnable: "Turn on for this device",
		pushDisable: "Turn off for this device",
		pushOn: "On for this device",
		pushUnsupported: "This browser does not support push notifications.",
		pushDenied:
			"Notifications are blocked for this site in the browser settings.",
		pushUnavailable: "Push notifications coming soon.",
		pushError: "Unable to change push notifications",
		types: {
			LIKE: "Likes on your posts",
			COMMENT: "Comments on your posts",
			FOLLOW: "New followers",
			MESSAGE: "Private messages",
		},
	},
};
const actions: Record<
	Locale,
	Record<NotificationType, (name: string) => string>
> = {
	fr: {
		LIKE: (n) => `${n} a aimé votre publication`,
		COMMENT: (n) => `${n} a commenté votre publication`,
		FOLLOW: (n) => `${n} vous suit`,
		MESSAGE: (n) => `${n} vous a envoyé un message`,
		POST_REJECTED: () => "Votre publication a été retirée par la modération",
		POST_RESTORED: () => "Votre publication a été rétablie par la modération",
		REPORT_REVIEWED: () => "Votre signalement a été traité, merci",
	},
	en: {
		LIKE: (n) => `${n} liked your post`,
		COMMENT: (n) => `${n} commented on your post`,
		FOLLOW: (n) => `${n} started following you`,
		MESSAGE: (n) => `${n} sent you a message`,
		POST_REJECTED: () => "Your post was removed by moderation",
		POST_RESTORED: () => "Your post was restored by moderation",
		REPORT_REVIEWED: () => "Your report was reviewed, thank you",
	},
};
export function notificationText(
	locale: Locale,
	item: Pick<Notification, "type" | "actor">,
) {
	return actions[locale][item.type](
		item.actor.name ?? notificationMessages[locale].unknown,
	);
}

export function formatNotificationDate(locale: Locale, value: string) {
	// ISO UTC fields are stable across Bun, Node and browser ICU versions.
	// toISOString retains the previous RangeError for an invalid timestamp.
	const utc = new Date(value).toISOString();
	const date =
		locale === "fr"
			? `${utc.slice(8, 10)}/${utc.slice(5, 7)}/${utc.slice(0, 4)}`
			: utc.slice(0, 10);
	return `${date} ${utc.slice(11, 16)} UTC`;
}
