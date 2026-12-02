<script setup lang="ts">
import { services } from '../../data/optional-services';

definePageMeta({ layout: 'basic' });
useHead({ title: 'Cookies - VigiEau' });
const links = [{ to: '/', text: 'Accueil' }, { text: 'Cookies' }];
const { topLevel, openPreferences } = useServiceConsent();
</script>

<template>
  <div class="fr-container">
    <AppBreadcrumb :links="links" />
    <h1>Cookies et services facultatifs</h1>
    <p>
      Vous pouvez consulter les restrictions d’eau, utiliser la carte et vous abonner aux alertes quel que soit votre choix.
      Les services ci-dessous sont activés avec votre accord. Vous pouvez les autoriser ou les refuser séparément.
    </p>
    <button v-if="topLevel" type="button" class="fr-btn" @click="openPreferences()">Gérer mes cookies</button>
    <h2 class="fr-mt-4w">Les services proposés</h2>
    <dl>
      <template v-for="service in services" :key="service.id">
        <dt class="fr-text--bold">{{ service.title }}</dt>
        <dd class="fr-mb-2w">{{ service.description }}</dd>
      </template>
    </dl>
    <h2>Comment votre choix est-il conservé ?</h2>
    <p>
      VigiEau mémorise votre réponse dans le stockage local de ce navigateur pendant six mois.
      La durée est la même pour un accord ou un refus. Vous pouvez changer d’avis à tout moment avec « Gérer mes cookies ».
      Si vous supprimez les données du site ou utilisez un autre navigateur, votre choix vous sera de nouveau demandé.
    </p>
    <p>
      Le site utilise aussi le stockage du navigateur pour son thème d’affichage et la mise en cache des fichiers de l’application.
      Les cartes VigiEau intégrées dans un autre site fonctionnent sans les trois services facultatifs.
    </p>
    <p>Consultez aussi la <NuxtLink to="/donnees-personnelles">politique de confidentialité</NuxtLink>.</p>
  </div>
</template>
