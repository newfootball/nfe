import { legalEntity } from "./entity";
import type { LegalDocument, Localized } from "./types";

const e = legalEntity.fr;
const n = legalEntity.en;

export const salesTerms: Localized<LegalDocument> = {
	fr: {
		title: "Conditions générales de vente",
		description:
			"Conditions générales de vente des offres payantes NFE : prix, paiement, durée, renouvellement, droit de rétractation, résiliation et médiation.",
		intro: `Les présentes conditions générales de vente (« CGV ») s'appliquent à toute souscription d'une offre payante (« Offre ») proposée par ${e.companyName} sur ${e.site} et l'application NFE. Elles complètent les conditions générales d'utilisation.`,
		sections: [
			{
				id: "vendeur",
				title: "1. Vendeur",
				blocks: [
					`${e.companyName}, ${e.legalForm}, ${e.registration}, siège social : ${e.address}, TVA : ${e.vatNumber}, contact : ${e.email}.`,
				],
			},
			{
				id: "offres",
				title: "2. Offres",
				blocks: [
					"Les caractéristiques essentielles de chaque Offre (fonctionnalités, durée, prix) sont présentées sur la page de souscription avant toute commande. L'utilisation de base de NFE reste gratuite. Les Offres sont destinées aux particuliers (joueurs, entraîneurs) comme aux professionnels (clubs, recruteurs) ; certaines dispositions ne s'appliquent qu'aux consommateurs.",
				],
			},
			{
				id: "prix",
				title: "3. Prix",
				blocks: [
					"Les prix sont indiqués en euros toutes taxes comprises (TTC) pour les consommateurs et hors taxes (HT) pour les professionnels lorsque cela est précisé. NFE peut modifier ses prix à tout moment ; le prix applicable est celui affiché au moment de la commande. Toute hausse appliquée à un abonnement en cours est notifiée au moins 30 jours avant le renouvellement, avec la faculté de résilier sans frais.",
				],
			},
			{
				id: "commande",
				title: "4. Commande",
				blocks: [
					"La commande s'effectue depuis votre compte : choix de l'Offre, récapitulatif, acceptation des CGV, puis paiement (bouton « Commander avec obligation de paiement » ou équivalent). Une confirmation de commande récapitulant ses éléments vous est adressée par e-mail et vaut contrat. NFE peut refuser une commande en cas de litige antérieur ou de suspicion de fraude.",
				],
			},
			{
				id: "paiement",
				title: "5. Paiement",
				blocks: [
					"Le paiement s'effectue par carte bancaire ou tout autre moyen proposé, via un prestataire de paiement sécurisé. NFE n'a jamais accès à vos coordonnées bancaires complètes. Pour un abonnement, le montant est prélevé à la souscription puis à chaque échéance. En cas d'échec de paiement, l'accès à l'Offre peut être suspendu jusqu'à régularisation. Une facture est disponible pour chaque paiement.",
				],
			},
			{
				id: "duree",
				title: "6. Durée et renouvellement",
				blocks: [
					"Les abonnements sont conclus pour la durée indiquée lors de la commande (mensuelle ou annuelle) et sont renouvelés tacitement pour une durée identique, sauf résiliation avant l'échéance. Pour un abonnement annuel souscrit par un consommateur, NFE vous informe de la date limite de résiliation au plus tôt 3 mois et au plus tard 1 mois avant l'échéance (article L.215-1 du Code de la consommation).",
				],
			},
			{
				id: "retractation",
				title: "7. Droit de rétractation",
				blocks: [
					"Le consommateur dispose d'un délai de 14 jours à compter de la souscription pour se rétracter, sans motif ni pénalité (article L.221-18 du Code de la consommation), en adressant une déclaration dénuée d'ambiguïté à " +
						e.email +
						" ou via le formulaire type ci-dessous. Le remboursement intervient dans les 14 jours, par le même moyen de paiement.",
					"Si vous demandez expressément l'exécution du service avant la fin du délai de rétractation, vous serez redevable d'un montant proportionnel au service fourni jusqu'à la rétractation (article L.221-25). Si vous avez demandé l'exécution immédiate d'un contenu numérique fourni sur support immatériel et renoncé expressément à votre droit de rétractation, celui-ci ne peut plus être exercé (article L.221-28, 13°).",
					"Formulaire type : « À l'attention de " +
						e.companyName +
						", " +
						e.email +
						". Je vous notifie par la présente ma rétractation du contrat portant sur l'Offre ci-dessous : " +
						e.offerName +
						", souscrite le : ……, nom du consommateur, adresse e-mail du compte, date. »",
				],
			},
			{
				id: "resiliation",
				title: "8. Résiliation",
				blocks: [
					"Vous pouvez résilier votre abonnement à tout moment depuis votre compte ou par e-mail ; la résiliation prend effet à la fin de la période en cours, déjà payée, sans remboursement au prorata sauf disposition légale contraire. Conformément à l'article L.215-1-1 du Code de la consommation, une fonctionnalité de résiliation par voie électronique est mise à disposition. La suppression du compte entraîne la résiliation de l'abonnement. NFE peut résilier un abonnement en cas de manquement grave aux CGU ; aucun remboursement n'est alors dû pour la période en cours.",
				],
			},
			{
				id: "garanties",
				title: "9. Garanties légales",
				blocks: [
					"Le consommateur bénéficie de la garantie légale de conformité des contenus et services numériques (articles L.224-25-1 et suivants du Code de la consommation) : en cas de défaut de conformité, NFE met le service en conformité ou, à défaut, procède à une réduction du prix ou à la résolution du contrat. Les réclamations sont à adresser à " +
						e.email +
						".",
				],
			},
			{
				id: "responsabilite",
				title: "10. Responsabilité",
				blocks: [
					"NFE est tenu d'une obligation de moyens dans la fourniture des Offres. Les Offres améliorent la visibilité et les outils mis à votre disposition mais ne garantissent aucun résultat sportif, essai, recrutement ou contrat. À l'égard des clients professionnels, la responsabilité de NFE est limitée au montant payé au titre des 12 derniers mois.",
				],
			},
			{
				id: "donnees",
				title: "11. Données personnelles",
				blocks: [
					"Les données nécessaires à la commande et à la facturation sont traitées conformément à la politique de confidentialité.",
				],
			},
			{
				id: "mediation",
				title: "12. Réclamations et médiation",
				blocks: [
					`Toute réclamation doit d'abord être adressée au service client : ${e.email}. À défaut de solution dans un délai de 2 mois, le consommateur peut saisir gratuitement le médiateur de la consommation : ${e.mediator} (articles L.612-1 et suivants du Code de la consommation).`,
				],
			},
			{
				id: "droit-applicable",
				title: "13. Droit applicable",
				blocks: [
					"Les présentes CGV sont soumises au droit français. À défaut d'accord amiable, le litige est porté devant les tribunaux compétents ; pour les clients professionnels, devant les tribunaux du ressort du siège de NFE.",
				],
			},
		],
	},
	en: {
		title: "Terms of sale",
		description:
			"Terms of sale for NFE paid offers: prices, payment, duration, renewal, right of withdrawal, cancellation and mediation.",
		intro: `These terms of sale ("Terms of sale") apply to any subscription to a paid offer ("Offer") provided by ${n.companyName} on ${n.site} and the NFE application. They supplement the terms of use.`,
		sections: [
			{
				id: "seller",
				title: "1. Seller",
				blocks: [
					`${n.companyName}, ${n.legalForm}, ${n.registration}, registered office: ${n.address}, VAT: ${n.vatNumber}, contact: ${n.email}.`,
				],
			},
			{
				id: "offers",
				title: "2. Offers",
				blocks: [
					"The main features of each Offer (functions, duration, price) are shown on the subscription page before ordering. Basic use of NFE remains free. Offers are intended for individuals (players, coaches) and professionals (clubs, scouts); some provisions apply to consumers only.",
				],
			},
			{
				id: "prices",
				title: "3. Prices",
				blocks: [
					"Prices are in euros including VAT for consumers, and excluding VAT for professionals where stated. NFE may change its prices at any time; the price applicable is the one displayed when ordering. Any increase applied to an ongoing subscription is notified at least 30 days before renewal, with the option to cancel free of charge.",
				],
			},
			{
				id: "order",
				title: "4. Ordering",
				blocks: [
					'Orders are placed from your account: choice of Offer, summary, acceptance of these Terms of sale, then payment ("Order with obligation to pay" button or equivalent). An order confirmation summarising its details is sent by email and forms the contract. NFE may refuse an order in case of a previous dispute or suspected fraud.',
				],
			},
			{
				id: "payment",
				title: "5. Payment",
				blocks: [
					"Payment is made by card or any other method offered, through a secure payment provider. NFE never has access to your full card details. For subscriptions, the amount is charged at sign-up and then at each renewal. If a payment fails, access to the Offer may be suspended until settled. An invoice is available for every payment.",
				],
			},
			{
				id: "duration",
				title: "6. Duration and renewal",
				blocks: [
					"Subscriptions run for the period chosen at checkout (monthly or yearly) and renew automatically for the same period unless cancelled before the renewal date. For yearly subscriptions taken by consumers, NFE informs you of the cancellation deadline no earlier than 3 months and no later than 1 month before renewal (article L.215-1 of the French Consumer Code).",
				],
			},
			{
				id: "withdrawal",
				title: "7. Right of withdrawal",
				blocks: [
					"Consumers have 14 days from subscription to withdraw, without reason or penalty (article L.221-18 of the French Consumer Code), by sending an unambiguous statement to " +
						n.email +
						" or using the model form below. Refunds are made within 14 days using the same payment method.",
					"If you expressly ask for the service to start before the end of the withdrawal period, you will owe an amount proportional to the service provided until withdrawal (article L.221-25). If you asked for immediate access to digital content not supplied on a tangible medium and expressly waived your right of withdrawal, it can no longer be exercised (article L.221-28, 13°).",
					'Model form: "To ' +
						n.companyName +
						", " +
						n.email +
						". I hereby give notice that I withdraw from the contract for the following Offer: " +
						n.offerName +
						', subscribed on: ……, consumer name, account email, date."',
				],
			},
			{
				id: "cancellation",
				title: "8. Cancellation",
				blocks: [
					"You can cancel your subscription at any time from your account or by email; cancellation takes effect at the end of the current paid period, with no pro-rata refund unless required by law. An online cancellation feature is provided in accordance with article L.215-1-1 of the French Consumer Code. Deleting your account cancels the subscription. NFE may terminate a subscription for serious breach of the Terms of use; no refund is then due for the current period.",
				],
			},
			{
				id: "warranties",
				title: "9. Legal warranties",
				blocks: [
					"Consumers benefit from the legal warranty of conformity for digital content and services (articles L.224-25-1 et seq. of the French Consumer Code): in case of non-conformity, NFE brings the service into conformity or, failing that, reduces the price or terminates the contract. Claims should be sent to " +
						n.email +
						".",
				],
			},
			{
				id: "liability",
				title: "10. Liability",
				blocks: [
					"NFE has an obligation of means in providing the Offers. Offers improve your visibility and tools but guarantee no sporting result, trial, signing or contract. For professional customers, NFE's liability is limited to the amount paid over the last 12 months.",
				],
			},
			{
				id: "data",
				title: "11. Personal data",
				blocks: [
					"Data needed for ordering and billing is processed in accordance with the privacy policy.",
				],
			},
			{
				id: "mediation",
				title: "12. Complaints and mediation",
				blocks: [
					`Complaints must first be sent to customer service: ${n.email}. If no solution is found within 2 months, consumers may refer the matter free of charge to the consumer mediator: ${n.mediator} (articles L.612-1 et seq. of the French Consumer Code).`,
				],
			},
			{
				id: "governing-law",
				title: "13. Governing law",
				blocks: [
					"These Terms of sale are governed by French law. Failing an amicable agreement, disputes are brought before the competent courts; for professional customers, before the courts of NFE's registered office.",
				],
			},
		],
	},
};
