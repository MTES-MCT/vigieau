<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { useServiceConsent } from '../composables/useServiceConsent';
import type { OptionalService } from '../composables/useServiceConsent';
import { bannerDescription, services } from '../data/optional-services';

defineProps<{ standaloneMap?: boolean }>();

const { topLevel, needsDecision, preferencesOpen, requestedService, allowed, save, openPreferences, closePreferences } = useServiceConsent();
const dialog = ref<HTMLDialogElement | null>(null);
const draft = ref<Partial<Record<OptionalService, boolean>>>({});
let opener: HTMLElement | null = null;

async function showOrClose(open: boolean) {
  const panel = dialog.value;
  if (!panel) return;
  if (!open) {
    if (panel.open) {
      panel.close();
      await nextTick();
      if (opener?.isConnected) opener.focus();
      else focusContent();
    }
    return;
  }
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  draft.value = Object.fromEntries(services.map(({ id }) => [id, allowed(id)]));
  panel.showModal();
  await nextTick();
  const target = services.find(({ id }) => id === requestedService.value);
  const targetId = target ? 'consent-' + target.id : 'consent-dialog-title';
  document.getElementById(targetId)?.focus();
}

function focusContent() {
  const content = document.querySelector<HTMLElement>('main');
  if (content) {
    if (!content.hasAttribute('tabindex')) content.tabIndex = -1;
    content.focus({ preventScroll: true });
  }
}

async function chooseAll(value: boolean) {
  const fromDialog = preferencesOpen.value;
  save(Object.fromEntries(services.map(({ id }) => [id, value])));
  if (!fromDialog) {
    await nextTick();
    focusContent();
  }
}

onMounted(() => { if (preferencesOpen.value) void showOrClose(true); });
watch(preferencesOpen, showOrClose, { flush: 'post' });
</script>

<template>
  <div v-if="topLevel">
    <section v-if="needsDecision" class="fr-consent-banner" aria-labelledby="consent-banner-title">
      <h2 id="consent-banner-title" class="fr-consent-banner__title">Cookies et services tiers</h2>
      <p>{{ bannerDescription }} Vous pouvez refuser ces services et continuer à utiliser le site. Vous pourrez modifier vos choix à tout moment.</p>
      <NuxtLink to="/cookies" class="fr-link">En savoir plus sur les cookies et les services</NuxtLink>
      <ul class="fr-btns-group fr-btns-group--inline-md fr-consent-banner__buttons">
        <li><button type="button" class="fr-btn" @click="chooseAll(true)">Tout accepter</button></li>
        <li><button type="button" class="fr-btn" @click="chooseAll(false)">Tout refuser</button></li>
        <li><button type="button" class="fr-btn fr-btn--secondary" @click="openPreferences()">Personnaliser</button></li>
      </ul>
    </section>
    <button v-else-if="standaloneMap" type="button" class="fr-btn fr-btn--tertiary-no-outline" @click="openPreferences()">
      Gérer mes cookies
    </button>
    <dialog
      ref="dialog"
      class="consent-dialog"
      aria-labelledby="consent-dialog-title"
      aria-describedby="consent-dialog-intro"
      @cancel.prevent="closePreferences()"
    >
      <div class="fr-modal__body">
        <div class="fr-modal__header">
          <button type="button" class="fr-btn--close fr-btn" @click="closePreferences()">Fermer</button>
        </div>
        <div class="fr-modal__content">
          <h2 id="consent-dialog-title" tabindex="-1" class="fr-modal__title">Gérer mes cookies</h2>
          <p id="consent-dialog-intro">Choisissez les services que vous souhaitez autoriser. Votre choix est conservé pendant six mois dans ce navigateur.</p>
          <form @submit.prevent="save(draft)">
            <fieldset class="fr-fieldset">
              <legend class="fr-fieldset__legend">Services facultatifs</legend>
              <div v-for="service in services" :key="service.id" class="fr-fieldset__element">
                <div class="fr-checkbox-group">
                  <input :id="`consent-${  service.id}`" v-model="draft[service.id]" type="checkbox" :aria-describedby="`consent-detail-${  service.id}`" />
                  <label class="fr-label" :for="`consent-${  service.id}`">{{ service.title }}</label>
                  <p :id="`consent-detail-${  service.id}`" class="fr-hint-text fr-mt-1v">{{ service.description }}</p>
                </div>
              </div>
            </fieldset>
            <ul class="fr-btns-group fr-btns-group--inline-md">
              <li><button type="submit" class="fr-btn">Enregistrer mes choix</button></li>
              <li><button type="button" class="fr-btn fr-btn--secondary" @click="chooseAll(true)">Tout accepter</button></li>
              <li><button type="button" class="fr-btn fr-btn--secondary" @click="chooseAll(false)">Tout refuser</button></li>
            </ul>
          </form>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.consent-dialog {
  width: min(40rem, calc(100% - 2rem));
  max-height: calc(100% - 2rem);
  margin: auto;
  padding: 0;
  border: 0;
  color: var(--text-default-grey);
  background: var(--background-default-grey);
}
.consent-dialog:not([open]) { display: none; }
.consent-dialog::backdrop { background: rgb(22 22 22 / 64%); }
</style>
