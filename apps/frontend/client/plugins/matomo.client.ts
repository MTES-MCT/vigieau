import { watch } from 'vue';
import { useServiceConsent } from '~/composables/useServiceConsent';
import { audiencePagePath, createMatomoAudience, matomoCollector } from '../utils/matomo-audience';

export default defineNuxtPlugin((nuxtApp) => {
  const config = useRuntimeConfig().public;
  const router = useRouter();
  const consent = useServiceConsent();
  const permitted = () => consent.allowed('matomo');
  const currentPage = () => audiencePagePath(router.currentRoute.value.matched.at(-1)?.path);
  const tracker = createMatomoAudience(
    window,
    matomoCollector(String(config.appEnv), String(config.matomoTestCollector)),
    permitted,
    currentPage,
  );

  nuxtApp.hook('app:mounted', () => {
    watch([permitted, currentPage], tracker.sync, { immediate: true, flush: 'sync' });
  });
  return { provide: { audience: tracker } };
});
