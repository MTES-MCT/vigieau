<script setup lang="ts">
import { ecosystemLinks, mandatoryLinks, ministryLogoText } from '../data/institutional-layout';
import { applyLightTheme } from '../utils/light-theme';
import {
  ensureButtonAccessibleText,
  trapTabKey,
} from '../utils/focus-management';

const route = useRoute();

const serviceDescription =
  "S'informer sur les restrictions d'eau en période de sécheresse";
let quickLinks: any[] = [];
const key = ref(0);

const skipLinks = [
  { id: 'main-content', text: 'Contenu' },
  { id: 'footer', text: 'Pied de page' },
];

const runTimeConfig = useRuntimeConfig().public;

function trapMenuFocus(event: KeyboardEvent): void {
  const menu = document.querySelector<HTMLElement>(
    '#header-navigation.fr-modal--opened',
  );
  if (menu) {
    trapTabKey(event, menu);
  }
}

function preserveFocusOnClosedHeaderEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape') {
    return;
  }

  const openedHeaderMenu = document.querySelector(
    '#header-navigation.fr-modal--opened',
  );
  const previousFocus = document.activeElement;
  if (openedHeaderMenu || !(previousFocus instanceof HTMLElement)) {
    return;
  }

  queueMicrotask(() => {
    if (
      document.activeElement?.id === 'button-menu'
      && previousFocus.isConnected
    ) {
      previousFocus.focus({ preventScroll: true });
    }
  });
}

function focusMenuAfterOpening(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element) || !target.closest('#button-menu')) {
    return;
  }

  focusOpenedMenuCloseButton();
}

function focusOpenedMenuCloseButton(attemptsRemaining = 5): void {
  requestAnimationFrame(() => {
    const menu = document.querySelector<HTMLElement>(
      '#header-navigation.fr-modal--opened',
    );
    const closeButton = menu?.querySelector<HTMLElement>('#close-button');
    closeButton?.focus();

    if (
      document.activeElement !== closeButton &&
      attemptsRemaining > 1
    ) {
      focusOpenedMenuCloseButton(attemptsRemaining - 1);
    }
  });
}

async function enhanceMenuButton(): Promise<void> {
  await nextTick();
  ensureButtonAccessibleText(document, 'button-menu', 'Menu');
}

onMounted(() => {
  document.addEventListener('keydown', preserveFocusOnClosedHeaderEscape, true);
  document.addEventListener('keydown', trapMenuFocus);
  document.addEventListener('click', focusMenuAfterOpening, true);
  applyLightTheme(document.documentElement, () => window.localStorage);

  watch(
    () => route.path,
    (newPath) => {
      quickLinks =
        newPath === '/situation'
          ? [
              {
                label: 'Données sécheresse',
                icon: 'ri-water-percent-line',
                to: '/donnees',
              },
              {
                label: 'Effectuer une nouvelle recherche',
                icon: 'ri-search-line',
                to: '/',
              },
              {
                label: 'Donner mon avis',
                icon: 'ri-survey-line',
                button: true,
                'data-cy': 'OpenFeedbackForm',
                onClick: utils.openTally,
              },
            ]
          : [
              {
                label: 'Données sécheresse',
                icon: 'ri-water-percent-line',
                to: '/donnees',
              },
            ];
      key.value++;
      void enhanceMenuButton();
    },
    { immediate: true },
  );
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', preserveFocusOnClosedHeaderEscape, true);
  document.removeEventListener('keydown', trapMenuFocus);
  document.removeEventListener('click', focusMenuAfterOpening, true);
});
</script>

<template>
  <DsfrSkipLinks :links="skipLinks" />

  <DsfrHeader
    :key="key"
    :logo-text="ministryLogoText"
    :quick-links="quickLinks"
    menu-modal-label="Menu"
    :show-beta="
      runTimeConfig.domainName !== 'vigieau.gouv.fr' ||
        runTimeConfig.domainProdNotActivated === 'true'
    "
    service-title="VigiEau"
    :service-description="serviceDescription"
  />
  <main id="main-content" role="main" tabindex="-1">
    <div class="fr-mb-8w">
      <div v-if="runTimeConfig.appEnv !== 'prod'" class="fr-container">
        <DsfrAlert
          title="Plateforme de développement"
          description="Plateforme de développement, les données sont fictives. Si vous souhaitez accéder à la plateforme de production, allez sur https://vigieau.gouv.fr"
          type="warning"
          class="fr-my-2w"
          :closeable="false"
        />
      </div>
      <slot />
    </div>
  </main>
  <DsfrFooter
    :logo-text="ministryLogoText"
    :mandatory-links="mandatoryLinks"
    :ecosystem-links="ecosystemLinks"
    :desc-text="serviceDescription"
    home-title="Accueil VigiEau"
    tabindex="-1"
  />
</template>

<style scoped lang="scss"></style>
