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
const quickLinks: Ref<any[]> = ref([]);
const navItems: Ref<any[]> = ref([]);

const logout = function () {
  authStore.logout();
  contextStore.resetContext();
  navigateTo('/api/auth/logout', { external: true });
};

const a11yCompliance: string = 'Non conforme';
const accountOptions = (icon: boolean) => {
  const links = [];
  if (['mte', 'departement'].includes(authStore.user?.role)) {
    links.push({
      text: 'Gestion des arrêtés municipaux',
      to: '/arrete-municipal',
      onclick: () => {
        navigateTo('/arrete-municipal');
      },
      icon: icon ? 'ri-article-fill' : null,
    });
    links.push({
      text: 'Mon département',
      to: '/mon-departement',
      onclick: () => {
        navigateTo('/mon-departement');
      },
      icon: icon ? 'ri-settings-3-line' : null,
    });
  }
  links.push({
    text: "Paramètres d'affichage",
    onclick: () => {
      modalSchemeOpened.value = true;
    },
    icon: icon ? 'ri-sun-fill' : null,
  });
  links.push({
    text: 'Déconnexion',
    onclick: logout,
    icon: icon ? 'ri-logout-box-r-line' : null,
  });
  return links;
};
const loadQuickLinks = async () => {
  const isAuthenticated = await authStore.isAuthenticated;
  const links = [];
  if (isAuthenticated && ['mte', 'departement'].includes(authStore.user?.role)) {
    links.push({
      label: 'Gestion des arrêtés cadre',
      to: '/arrete-cadre',
    });
    links.push({
      label: 'Gestion des arrêtés de restriction',
      to: '/arrete-restriction',
    });
  }
  if (isAuthenticated && authStore.isMte) {
    links.push({ label: 'Journal d’activité', to: '/journal-activite' });
  }
  if (isAuthenticated) {
    links.push({
      label: 'Mon compte',
      icon: 'ri-account-circle-fill',
      to: '#',
      onclick: ($event) => {
        $event?.preventDefault();
        accountOpened.value = !accountOpened.value;
        setTimeout(() => {
          const buttons = document.querySelector('.fr-header__tools-links');
          const menu = document.getElementById('account-menu-list');
          if (!buttons || !menu) {
            return;
          }
          const bounds = buttons.getBoundingClientRect();
          menu.style.right = document.documentElement.clientWidth - bounds.right + 'px';
          menu.style.top = bounds.bottom + window.scrollY + 'px';
        });
      },
    });
  }
  quickLinks.value = links;
};
const loadNavItems = async () => {
  const isAuthenticated = await authStore.isAuthenticated;
  const links = [];

  if (isAuthenticated && ['mte', 'departement'].includes(authStore.user?.role)) {
    links.push({
      text: 'Gestion des arrêtés cadre',
      to: '/arrete-cadre',
    });
    links.push({
      text: 'Gestion des arrêtés de restriction',
      to: '/arrete-restriction',
    });
  }
  if (isAuthenticated) {
    links.push({
      title: 'Mon compte',
      links: accountOptions(false),
    });
  }
  if (isAuthenticated && authStore.isMte) {
    links.push({ text: 'Journal d’activité', to: '/journal-activite' });
  }
  navItems.value = links;
};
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

const onKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    accountOpened.value = false;
  }
};

const onDocumentClick = (e: MouseEvent) => {
  handleElementClick(e.target as HTMLElement);
};

const handleElementClick = (el: HTMLElement) => {
  if (el === document.getElementById('account-menu-list')) {
    return;
  }

  if (!el?.parentNode) {
    accountOpened.value = false;
    return;
  }

  handleElementClick(el.parentNode as HTMLElement);
};

onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onKeyDown);
});
onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onKeyDown);
});

watch(
  () => authStore.user,
  async () => {
    await loadQuickLinks();
    await loadNavItems();
  },
  { immediate: true },
);
</script>

<template>
  <DsfrSkipLinks :links="skipLinks" />
  <DsfrHeader
    :service-title="serviceTitle"
    :service-description="serviceDescription"
    :logo-text="logoText"
    :quick-links="quickLinks"
    menu-modal-label="Menu"
    home-to="/"
  >
    <template v-if="navItems.length" #mainnav>
      <DsfrNavigation :nav-items="navItems" />
    </template>
  </DsfrHeader>
  <div v-show="accountOpened" id="account-menu-list" class="fr-header__menu-list-link">
    <div class="fr-menu">
      <ul class="fr-menu__list">
        <template v-for="action of accountOptions(true)" :key="action.text">
          <li>
            <a
              class="fr-nav__link"
              @click="
                action.onclick();
                accountOpened = false;
              "
            >
              <VIcon :name="action.icon" class="fr-mr-1w" />
              {{ action.text }}
            </a>
          </li>
        </template>
      </ul>
    </div>
  </div>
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
.fr-header__menu-list-link {
  z-index: 1000;
  position: absolute;
  top: 100px;
  right: -1000px;

  ul {
    list-style-type: none;

    li {
      padding: 0;
    }
  }

  a:not([href]) {
    color: inherit;

    &:hover {
      background-color: var(--hover-tint);
      --underline-hover-width: var(--underline-max-width);
    }
  }
}

@media (min-width: 62em) {
  .fr-header {
    .fr-nav {
      display: none;
    }
  }
}

@media (max-width: 61.99em) {
  .fr-header {
    .fr-header__menu-links {
      display: none;
    }
  }
}
</style>
