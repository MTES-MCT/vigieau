import { useServiceConsent } from '../composables/useServiceConsent';

export const ministryLogoText = [
  'Ministère',
  'de la Transition',
  'écologique,',
  'de la Biodiversité',
  'et des Négociations',
  'internationales',
  'sur le climat et la nature',
];

const mandatoryLinks = [
  {
    label: 'Accessibilité : Partiellement conforme',
    to: '/accessibilite',
  },
  {
    label: 'Mentions légales',
    to: '/mentions-legales',
  },
  {
    label: 'Données personnelles',
    to: '/donnees-personnelles',
  },
  {
    label: 'Cookies',
    to: '/cookies',
  },
];
export function useFooterLinks() {
  const { topLevel, openPreferences } = useServiceConsent();
  return topLevel
    ? [...mandatoryLinks, { label: 'Gérer mes cookies', button: true, onClick: () => openPreferences() }]
    : mandatoryLinks;
}
export const ecosystemLinks = [
  {
    label: 'legifrance.gouv.fr',
    href: 'https://legifrance.gouv.fr',
    title: 'Légifrance, nouvelle fenêtre',
  },
  {
    label: 'info.gouv.fr',
    href: 'https://info.gouv.fr',
    title: 'Informations gouvernementales, nouvelle fenêtre',
  },
  {
    label: 'service-public.gouv.fr',
    href: 'https://service-public.gouv.fr',
    title: 'Informations et démarches administratives, nouvelle fenêtre',
  },
  {
    label: 'data.gouv.fr',
    href: 'https://data.gouv.fr',
    title: 'Plateforme des données publiques, nouvelle fenêtre',
  },
];
