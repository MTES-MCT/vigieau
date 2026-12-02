export const bannerDescription = 'Avec votre accord, VigiEau peut mesurer la fréquentation avec Matomo, diagnostiquer les erreurs et les lenteurs avec Sentry et ouvrir les formulaires d’avis de Tally à votre demande.';

export const services = [
  {
    id: 'matomo',
    title: 'Mesure d’audience (Matomo)',
    description: 'Compter les visites et les usages du site pour améliorer VigiEau. Matomo fonctionne sans déposer de cookie de mesure d’audience.',
  },
  {
    id: 'sentry',
    title: 'Diagnostic technique (Sentry)',
    description: 'Aider l’équipe à corriger les erreurs et les lenteurs. Sentry reçoit le type d’erreur, sa position dans le code, la version et l’environnement de l’application, ainsi que des durées de chargement ou de navigation sur un échantillon de visites.',
  },
  {
    id: 'tally',
    title: 'Formulaires d’avis (Tally)',
    description: 'Ouvrir un formulaire à votre demande. Tally et ses prestataires techniques traitent les informations nécessaires à son affichage et peuvent mémoriser votre session et votre réponse.',
  },
] as const;
