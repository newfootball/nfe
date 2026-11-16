export const scoutingMessages = {
	fr: {
		title: "Recherche de joueurs",
		forbidden: "Réservé aux recruteurs et aux clubs.",
		position: "Poste",
		anyPosition: "Tous les postes",
		anyLevel: "Tous les niveaux",
		openOnly: "Ouverts aux opportunités uniquement",
		pickCity: "Choisissez une ville pour lancer la recherche.",
		empty: "Aucun joueur dans cette zone.",
		error: "Recherche indisponible.",
		previous: "Précédent",
		next: "Suivant",
	},
	en: {
		title: "Player search",
		forbidden: "Reserved to recruiters and clubs.",
		position: "Position",
		anyPosition: "All positions",
		anyLevel: "All levels",
		openOnly: "Open to opportunities only",
		pickCity: "Pick a city to start searching.",
		empty: "No player in this area.",
		error: "Search unavailable.",
		previous: "Previous",
		next: "Next",
	},
} as const;

export const scoutStatusMessages = {
	fr: {
		pending: {
			title: "Vérification en cours",
			body: "Votre compte recruteur ou club est en cours de vérification par notre équipe. La recherche de joueurs sera disponible dès sa validation.",
		},
		rejected: {
			title: "Vérification refusée",
			body: "Votre compte n'a pas pu être vérifié, la recherche de joueurs reste fermée. Contactez-nous pour en savoir plus.",
		},
		contact: "Nous contacter",
	},
	en: {
		pending: {
			title: "Verification in progress",
			body: "Our team is reviewing your recruiter or club account. Player search opens once it is approved.",
		},
		rejected: {
			title: "Verification declined",
			body: "Your account could not be verified, so player search stays closed. Contact us to learn more.",
		},
		contact: "Contact us",
	},
} as const;
