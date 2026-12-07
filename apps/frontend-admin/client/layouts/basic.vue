<script setup lang="ts">
import { useScheme } from '@gouvminint/vue-dsfr';
import type { Ref } from 'vue';
import { useAuthStore } from '~/stores/auth';
import { useContextStore } from '~/stores/context';

const runTimeConfig = useRuntimeConfig().public;
const authStore = useAuthStore();
const contextStore = useContextStore();
const serviceTitle = runTimeConfig.appName as string;
const logoText = [
  'Ministère',
  'de la Transition',
  'écologique,',
  'de la Biodiversité',
  'et des Négociations',
  'internationales',
  'sur le climat et la nature',
];
const serviceDescription = 'Saisir et gérer les arrêtés de restriction des usages de l’eau';
const skipLinks = [
  { id: 'main-content', text: 'Contenu' },
  { id: 'footer', text: 'Pied de page' },
];
const modalSchemeOpened = ref(false);
const schemeFormRef = ref(null);
const { theme, scheme, setScheme } = useScheme() as any;
const accountOpened = ref(false);
const route = useRoute();
const showAlerts = computed(() => authStore.user && route.path !== '/connexion' && route.path !== '/');
const managesDecrees = computed(() => ['mte', 'departement'].includes(authStore.user?.role ?? ''));
const managementLinks = computed(() => {
  const links = [];
  if (managesDecrees.value) {
    links.push(
      { text: 'Gestion des arrêtés cadre', to: '/arrete-cadre' },
      { text: 'Gestion des arrêtés de restriction', to: '/arrete-restriction' },
    );
  }
  if (authStore.isMte) {
    links.push({ text: 'Journal d’activité', to: '/journal-activite' });
  }
  return links;
});

const logout = () => {
  authStore.logout();
  contextStore.resetContext();
  navigateTo('/api/auth/logout', { external: true });
};

const closeNavigation = (hideMobileMenu: () => void) => {
  accountOpened.value = false;
  if (document.getElementById('header-navigation')?.classList.contains('fr-modal--opened')) {
    hideMobileMenu();
  }
};

const showPreferences = (hideMobileMenu: () => void) => {
  closeNavigation(hideMobileMenu);
  modalSchemeOpened.value = true;
};

const closeAccountOnOutside = (event: Event) => {
  if (event.target instanceof Element && !event.target.closest('.vigieau-account-navigation')) {
    accountOpened.value = false;
  }
};

const onAccountEscape = (event: KeyboardEvent) => {
  if (accountOpened.value) {
    event.stopPropagation();
    accountOpened.value = false;
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>('button[aria-controls="account-menu-list"]')?.focus();
  }
};

const a11yCompliance: string = 'Non conforme';
const { topLevel, openPreferences } = useServiceConsent();
const mandatoryLinks: any[] = [
  {
    label: `Accessibilité : ${a11yCompliance}`,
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
  { label: 'Cookies', to: '/cookies' },
  ...(topLevel ? [{ label: 'Gérer mes cookies', button: true, onClick: () => openPreferences() }] : []),
];
const ecosystemLinks = [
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
const closeModal = () => {
  modalSchemeOpened.value = false;
};
const saveScheme = () => {
  preferences.scheme = schemeFormRef.value?.currentScheme;
  closeModal();
};
const modalActions: Ref<any[]> = ref([
  {
    label: 'Enregistrer',
    onClick: saveScheme,
  },
  {
    label: 'Annuler',
    onClick: closeModal,
    secondary: true,
  },
]);

const preferences = reactive({
  theme: undefined,
  scheme: undefined,
});

onMounted(() => {
  preferences.theme = theme.value;
  preferences.scheme = scheme.value;
  // preferences.scheme = 'light';

  watchEffect(() => {
    preferences.theme = theme.value;
  });

  watchEffect(() => setScheme(preferences.scheme));
});

onMounted(() => {
  document.addEventListener('click', closeAccountOnOutside);
  document.addEventListener('focusin', closeAccountOnOutside);
});
onUnmounted(() => {
  document.removeEventListener('click', closeAccountOnOutside);
  document.removeEventListener('focusin', closeAccountOnOutside);
});
</script>

<template>
  <DsfrSkipLinks :links="skipLinks" />
  <DsfrHeader
    :service-title="serviceTitle"
    :service-description="serviceDescription"
    :logo-text="logoText"
    menu-modal-label="Menu"
    home-to="/"
  >
    <template v-if="authStore.user" #mainnav="{ hidemodal }">
      <DsfrNavigation class="vigieau-navigation" label="Navigation principale">
        <DsfrNavigationItem v-for="link in managementLinks" :key="link.to">
          <NuxtLink class="fr-nav__link" :to="link.to" @click="closeNavigation(hidemodal)">{{ link.text }}</NuxtLink>
        </DsfrNavigationItem>
        <DsfrNavigationItem class="vigieau-account-navigation" @keydown.esc="onAccountEscape">
          <DsfrNavigationMenu
            id="account-menu-list"
            title="Mon compte"
            :expanded-id="accountOpened ? 'account-menu-list' : ''"
            @toggle-id="accountOpened = !accountOpened"
          >
            <DsfrNavigationMenuItem v-if="managesDecrees">
              <NuxtLink class="fr-nav__link" to="/arrete-municipal" @click="closeNavigation(hidemodal)">
                Gestion des arrêtés municipaux
              </NuxtLink>
            </DsfrNavigationMenuItem>
            <DsfrNavigationMenuItem v-if="managesDecrees">
              <NuxtLink class="fr-nav__link" to="/mon-departement" @click="closeNavigation(hidemodal)">
                Mon département
              </NuxtLink>
            </DsfrNavigationMenuItem>
            <DsfrNavigationMenuItem>
              <button type="button" class="fr-nav__link" @click="showPreferences(hidemodal)">Paramètres d'affichage</button>
            </DsfrNavigationMenuItem>
            <DsfrNavigationMenuItem>
              <button type="button" class="fr-nav__link" @click="logout">Déconnexion</button>
            </DsfrNavigationMenuItem>
          </DsfrNavigationMenu>
        </DsfrNavigationItem>
      </DsfrNavigation>
    </template>
  </DsfrHeader>
  <main id="main-content" tabindex="-1">
    <div v-if="!+runTimeConfig.isProd" class="fr-container fr-mb-6w">
      <DsfrAlert
        description="Plateforme de développement, les données sont fictives. Si vous souhaitez accéder à la plateforme de production, allez sur https://admin.vigieau.beta.gouv.fr"
        type="warning"
        class="fr-my-2w"
        :closeable="false"
      />
    </div>
    <MixinsAlerts v-if="showAlerts" class="fr-mb-2w" />
    <div class="fr-container fr-my-4w">
      <slot />
    </div>
  </main>
  <p v-if="authStore.user" class="fr-container fr-text--sm">
    Les actions et consultations dans cet espace sont enregistrées pendant deux ans.
    <NuxtLink to="/donnees-personnelles">En savoir plus sur l’utilisation des données</NuxtLink>.
  </p>
  <DsfrFooter
    :logo-text="logoText"
    :mandatory-links="mandatoryLinks"
    :ecosystem-links="ecosystemLinks"
    :desc-text="serviceDescription"
    home-title="Accueil VigiEau Admin"
    home-link="/"
    tabindex="-1"
  />
  <DsfrModal :opened="modalSchemeOpened" title="Paramètres d'affichage" :actions="modalActions" @close="closeModal">
    <SchemeForm ref="schemeFormRef" />
  </DsfrModal>
</template>

<style lang="scss">
@media (min-width: 62em) {
  .vigieau-navigation .fr-nav__list > .fr-nav__item.vigieau-account-navigation {
    position: relative;
    margin-inline-start: auto;

    .fr-menu {
      inset-inline-end: 0;
    }
  }
}
</style>
