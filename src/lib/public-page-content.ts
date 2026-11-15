// Verbatim legacy copy from messages/{fr,en}.json at 434d2af.
// Legal documents live in ./legal.
export const publicPageContent = {
	fr: {
		"about-us": {
			title: "Découvrez les talents du football amateur",
			description:
				"Football Talent Network est une plateforme dédiée à la mise en relation des joueurs, entraîneurs et clubs de football amateur. Nous croyons en l'accessibilité des opportunités footballistiques pour tous, quelle que soit leur origine.",
			"mission-title": "Notre mission",
			mission:
				"Créer une communauté dynamique où les talents du football peuvent être découverts, développés et mis en lumière. Nous mettons en relation des joueurs passionnés avec des entraîneurs et des clubs, favorisant la croissance du football amateur.",
			join: "Rejoindre la communauté",
			contact: "Nous contacter",
			"for-players-title": "Pour les joueurs",
			"for-players":
				"Créez votre profil, mettez en valeur vos compétences et faites-vous découvrir par des clubs et des entraîneurs. Partagez votre parcours et connectez-vous avec d'autres joueurs.",
			"for-coaches-title": "Pour les entraîneurs",
			"for-coaches":
				"Trouvez des talents prometteurs, partagez votre expertise et développez votre réputation dans la communauté du football amateur.",
			"for-clubs-title": "Pour les clubs",
			"for-clubs":
				"Découvrez des joueurs talentueux, connectez-vous avec des entraîneurs qualifiés et développez la présence de votre club dans le football amateur.",
			"values-title": "Nos valeurs",
			"value-community": "Communauté",
			"value-community-desc":
				"Créer des liens forts au sein de la communauté footballistique",
			"value-opportunity": "Opportunité",
			"value-opportunity-desc":
				"Créer des chances pour que les talents brillent et se développent",
			"value-development": "Développement",
			"value-development-desc":
				"Soutenir la croissance des joueurs, entraîneurs et clubs",
			"value-inclusivity": "Inclusivité",
			"value-inclusivity-desc":
				"Accueillir tous ceux qui partagent notre passion pour le football",
		},
		contact: {
			title: "Nous contacter",
			"email-label": "Email",
			description:
				"Une question ou un retour ? Écrivez-nous, nous vous répondrons rapidement.",
			"social-title": "Suivez-nous",
			"form-name": "Nom",
			"form-email": "Email",
			"form-subject": "Sujet",
			"form-message": "Message",
			"form-honeypot": "Ne pas remplir ce champ",
			"form-submit": "Envoyer",
			"form-pending": "Envoi…",
			"form-privacy":
				"Vos informations servent uniquement à répondre à votre message.",
			"form-success": "Merci, votre message a bien été envoyé.",
			"form-again": "Envoyer un autre message",
			"form-invalid": "Vérifiez les champs du formulaire.",
			"form-expired": "La page a expiré. Rechargez-la puis réessayez.",
			"form-challenge": "La vérification anti-robot a échoué. Réessayez.",
			"form-rate": "Trop d'envois récents. Réessayez dans quelques minutes.",
			"form-unavailable":
				"L'envoi est indisponible pour le moment. Écrivez-nous directement par email.",
			"direct-label": "Ou écrivez-nous directement",
		},
		splash: {
			"get-started": "Commencer",
			"new-way-to-experience-football":
				"Une nouvelle façon d'expériencer le football.",
			title: "New Football Experience",
		},
	},
	en: {
		"about-us": {
			title: "Discover Amateur Football Talent",
			description:
				"Football Talent Network is a platform dedicated to connecting amateur football players, coaches, and clubs. We believe in making football opportunities accessible to everyone, regardless of their background.",
			"mission-title": "Our Mission",
			mission:
				"To create a vibrant community where football talent can be discovered, nurtured, and given opportunities to shine. We connect passionate players with coaches and clubs, fostering the growth of amateur football.",
			join: "Join Our Community",
			contact: "Contact Us",
			"for-players-title": "For Players",
			"for-players":
				"Create your profile, showcase your skills, and get discovered by clubs and coaches. Share your journey and connect with other players.",
			"for-coaches-title": "For Coaches",
			"for-coaches":
				"Find promising talent, share your expertise, and build your reputation in the amateur football community.",
			"for-clubs-title": "For Clubs",
			"for-clubs":
				"Discover talented players, connect with qualified coaches, and grow your club's presence in the amateur football scene.",
			"values-title": "Our Values",
			"value-community": "Community",
			"value-community-desc":
				"Building strong connections within the football community",
			"value-opportunity": "Opportunity",
			"value-opportunity-desc": "Creating chances for talent to shine and grow",
			"value-development": "Development",
			"value-development-desc":
				"Supporting the growth of players, coaches, and clubs",
			"value-inclusivity": "Inclusivity",
			"value-inclusivity-desc":
				"Welcoming all who share our passion for football",
		},
		contact: {
			title: "Contact Us",
			"email-label": "Email",
			description:
				"Have a question or feedback? Write to us and we will get back to you soon.",
			"social-title": "Follow us",
			"form-name": "Name",
			"form-email": "Email",
			"form-subject": "Subject",
			"form-message": "Message",
			"form-honeypot": "Leave this field empty",
			"form-submit": "Send",
			"form-pending": "Sending…",
			"form-privacy": "Your details are only used to reply to your message.",
			"form-success": "Thank you, your message has been sent.",
			"form-again": "Send another message",
			"form-invalid": "Please check the form fields.",
			"form-expired": "This page has expired. Reload it and try again.",
			"form-challenge": "The anti-bot check failed. Please try again.",
			"form-rate": "Too many recent messages. Try again in a few minutes.",
			"form-unavailable":
				"Sending is unavailable right now. Please email us directly.",
			"direct-label": "Or email us directly",
		},
		splash: {
			"get-started": "Get Started",
			"new-way-to-experience-football": "A new way to experience football.",
			title: "New Football Experience",
		},
	},
} as const;
export type PublicPageLocale = keyof typeof publicPageContent;
