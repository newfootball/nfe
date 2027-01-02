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
		preferencesHint: "Choisis les notifications que tu souhaites recevoir.",
		preferencesUnavailable: "Préférences bientôt disponibles.",
		preferencesSaved: "Préférences enregistrées",
		inApp: "Dans l’app",
		push: "Push",
		pushTitle: "Notifications push",
		pushHint:
			"Reçois les notifications sur cet appareil, même quand NFE est fermé. Les décisions de modération sont toujours envoyées.",
		pushEnable: "Activer sur cet appareil",
		pushDisable: "Désactiver sur cet appareil",
		pushOn: "Activées sur cet appareil",
		pushColumnHint:
			"Push : alertes reçues même quand NFE est fermé, sur les appareils où tu les actives ci-dessous.",
		pushUnsupported:
			"Ce navigateur ne prend pas en charge les notifications push.",
		pushInstall:
			"Sur iPhone et iPad, ajoute d’abord NFE à ton écran d’accueil : touche Partager, puis « Sur l’écran d’accueil ». Ouvre ensuite NFE depuis son icône et reviens ici pour activer les notifications push.",
		pushDenied:
			"Les notifications sont bloquées pour ce site dans les réglages du navigateur.",
		pushUnavailable: "Notifications push bientôt disponibles.",
		pushError: "Impossible de modifier les notifications push",
		types: {
			LIKE: "J’aime sur tes publications",
			COMMENT: "Commentaires sur tes publications",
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
		pushColumnHint:
			"Push: alerts you get even when NFE is closed, on devices where you turn them on below.",
		pushUnsupported: "This browser does not support push notifications.",
		pushInstall:
			"On iPhone and iPad, add NFE to your home screen first: tap Share, then “Add to Home Screen”. Then open NFE from its icon and come back here to turn on push notifications.",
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
		LIKE: (n) => `${n} a aimé ta publication`,
		COMMENT: (n) => `${n} a commenté ta publication`,
		FOLLOW: (n) => `${n} te suit`,
		MESSAGE: (n) => `${n} t’a envoyé un message`,
		POST_REJECTED: () => "Ta publication a été retirée par la modération",
		POST_RESTORED: () => "Ta publication a été rétablie par la modération",
		REPORT_REVIEWED: () => "Ton signalement a été traité, merci",
		PLAYER_MATCH: (n) => `${n} correspond à une de tes recherches`,
	},
	en: {
		LIKE: (n) => `${n} liked your post`,
		COMMENT: (n) => `${n} commented on your post`,
		FOLLOW: (n) => `${n} started following you`,
		MESSAGE: (n) => `${n} sent you a message`,
		POST_REJECTED: () => "Your post was removed by moderation",
		POST_RESTORED: () => "Your post was restored by moderation",
		REPORT_REVIEWED: () => "Your report was reviewed, thank you",
		PLAYER_MATCH: (n) => `${n} matches one of your searches`,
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

// The viewer's timezone is unknown during SSR, so the first render shows the UTC
// day only; the local day and time replace it once hydrated.
export function formatNotificationDate(
	locale: Locale,
	value: string,
	local: boolean,
) {
	// Numeric fields are stable across Bun, Node and browser ICU versions.
	// toISOString throws a RangeError for an invalid timestamp.
	const instant = new Date(value),
		utc = instant.toISOString();
	const shown = local
		? new Date(
				instant.getTime() - instant.getTimezoneOffset() * 60_000,
			).toISOString()
		: utc;
	const date =
		locale === "fr"
			? `${shown.slice(8, 10)}/${shown.slice(5, 7)}/${shown.slice(0, 4)}`
			: shown.slice(0, 10);
	return local ? `${date} ${shown.slice(11, 16)}` : date;
}
