<script setup lang="ts">
import { useServiceConsent } from '../composables/useServiceConsent';
import { isTallySubmission, TALLY_FEEDBACK_IFRAME_TITLE, TALLY_FORM_URL, TALLY_OPEN_EVENT } from '../utils/tally-popup';

const { allowed, openPreferences } = useServiceConsent();
const route = useRoute();
const opened = ref(false);
const frame = ref<HTMLIFrameElement>();
const origin = shallowRef<HTMLElement>();
let closeTimer: number | undefined;

function close() {
  window.clearTimeout(closeTimer);
  opened.value = false;
}

function open() {
  if (route.path !== '/situation' || window.self !== window.top) return;
  const active = document.activeElement;
  origin.value = active?.closest('#header-navigation')
    ? document.querySelector<HTMLElement>('#button-menu') ?? undefined
    : active instanceof HTMLElement ? active : undefined;
  if (!allowed('tally')) {
    origin.value?.focus();
    openPreferences('tally');
    return;
  }
  opened.value = true;
}

function onMessage(event: MessageEvent) {
  if (opened.value && isTallySubmission(event, frame.value?.contentWindow ?? null)) {
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(close, 2000);
  }
}

watch(() => allowed('tally') && route.path === '/situation', enabled => {
  if (!enabled) close();
}, { flush: 'sync' });

onMounted(() => {
  window.addEventListener(TALLY_OPEN_EVENT, open);
  window.addEventListener('message', onMessage);
});
onBeforeUnmount(() => {
  window.clearTimeout(closeTimer);
  window.removeEventListener(TALLY_OPEN_EVENT, open);
  window.removeEventListener('message', onMessage);
});
</script>

<template>
  <AccessibleModal
    :opened="opened" :origin="origin" title="Donner mon avis sur VigiEau"
    modal-id="feedback-form" initial-focus="iframe" @close="close"
  >
    <iframe
      v-if="opened && allowed('tally')" ref="frame" :src="TALLY_FORM_URL"
      :title="TALLY_FEEDBACK_IFRAME_TITLE" referrerpolicy="no-referrer" class="feedback-frame"
    />
  </AccessibleModal>
</template>

<style scoped>
.feedback-frame {
  width: 100%;
  height: min(60vh, 38rem);
  border: 0;
}
</style>
