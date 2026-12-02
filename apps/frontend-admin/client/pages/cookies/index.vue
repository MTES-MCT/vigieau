<script setup lang="ts">
definePageMeta({
  layout: 'basic',
  publicInformation: true,
});

useHead({ title: `Cookies - ${useRuntimeConfig().public.appName}` });
const { topLevel, openPreferences } = useServiceConsent();
const links = [{ to: '/', text: 'Accueil' }, { text: 'Cookies' }];
</script>

<template>
  <DsfrBreadcrumb :links="links" />
  <h1>Cookies et stockage local</h1>
  <h2>Diagnostic technique facultatif</h2>
  <p>
    Avec votre accord, Sentry transmet le type d’erreur, son emplacement dans le code, la version de l’application et son environnement
    pour aider l’équipe à résoudre le problème. Sentry mesure aussi des durées de chargement et de navigation sur un échantillon
    de visites. Vous pouvez utiliser VigiEau Admin quel que soit votre choix.
  </p>
  <p>
    Votre accord ou votre refus est conservé pendant six mois dans le stockage local de ce navigateur.
    Vous pouvez le modifier à tout moment ou supprimer les données du site pour que le choix vous soit à nouveau proposé.
  </p>
  <button v-if="topLevel" type="button" class="fr-btn fr-mb-3w" @click="openPreferences()">Gérer mes cookies</button>
  <h2>Connexion à VigiEau Admin</h2>
  <p>
    Lorsque vous vous connectez avec ProConnect, VigiEau Admin utilise le cookie <code>regleau_session</code> pour garder votre session
    ouverte. Sa durée de validité est de sept jours, renouvelée lorsque vous utilisez le service. La déconnexion met fin à la session. Si
    vous bloquez ce cookie dans votre navigateur, vous ne pourrez plus rester connecté.
  </p>
  <h2>Préférence d’affichage</h2>
  <p>
    Le réglage du thème clair, sombre ou système est conservé dans le stockage local de votre navigateur sous le nom
    <code>vue-dsfr-scheme</code>. Vous pouvez le modifier dans « Mon compte », puis « Paramètres d’affichage », ou l’effacer en supprimant
    les données du site dans votre navigateur.
  </p>
  <p>
    Pour en savoir plus sur les données utilisées par VigiEau Admin, consultez la
    <NuxtLink to="/donnees-personnelles">politique de confidentialité</NuxtLink>.
  </p>
</template>
