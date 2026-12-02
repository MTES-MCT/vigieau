<script setup lang="ts">
import type { Ref } from 'vue';

definePageMeta({
  layout: 'basic',
  publicInformation: true,
});

const appName = useRuntimeConfig().public.appName;
const email = useRuntimeConfig().public.email;
useHead({
  title: `Données personnelles - ${appName}`,
});

const links: Ref<any[]> = ref([{ to: '/', text: 'Accueil' }, { text: 'Données personnelles' }]);
</script>

<template>
  <DsfrBreadcrumb :links="links" />
  <div>
    <h1>Politique de confidentialité</h1>
    <h2>Qui est responsable ?</h2>
    <p>
      {{ appName }} est un service numérique développé au sein de la Direction générale de l’Aménagement, du Logement et de la Nature. Ce
      service permet aux agents en DDT de saisir les arrêtés de cadre et de restriction relatifs à la gestion de la sécheresse.
      {{ appName }} permet d’alimenter le site VigiEau, visant à informer les usagers de l’eau sur les restrictions de l’usage de l’eau en
      vigueur localement en France.<br /><br />
      Le responsable de l’utilisation des données est la DGALN, représentée par M. Philippe Mazenc, directeur général de l’aménagement, du
      logement et de la nature.
    </p>
    <h2>Diagnostic technique facultatif</h2>
    <p>
      Avec votre consentement, VigiEau Admin utilise Sentry pour diagnostiquer les erreurs et les lenteurs.
      Vous pouvez retirer votre accord à tout moment depuis <NuxtLink to="/cookies">la page Cookies</NuxtLink>.
      Ces signalements sont distincts du journal des opérations des agents.
    </p>
    <h2>Pourquoi traitons-nous ces données ?</h2>
    <div class="fr-mb-2w">
      {{ appName }} traite des données à caractère personnel pour :<br />
      <ul>
        <li>Gérer les comptes utilisateurs des agents en services déconcentrés (DDT, DREAL et MTECT)</li>
        <li>Envoyer des notifications par mail pour fluidifier la saisie des arrêtés sécheresse</li>
        <li>
          Assurer la traçabilité des actions et consultations, rechercher l’origine des modifications et analyser les incidents, notamment
          lors de la comparaison de deux saisons sécheresse.
        </li>
      </ul>
    </div>
    <h2>Quelles sont les données que nous traitons ?</h2>
    <div class="fr-mb-2w">
      {{ appName }} traite les données à caractère personnel suivantes :<br />
      <ul>
        <li>Adresse e-mail</li>
        <li>Nom Prénom</li>
        <li>Administration et département où exerce l’agent</li>
        <li>
          Traces d’activité : identité et droits de l’auteur, date, action, ressources concernées, changements métier, résultat et contexte
          technique limité de la requête.
        </li>
      </ul>
      <p>
        Les traces ne contiennent pas les mots de passe, cookies, jetons ProConnect ni le contenu des documents. L’accès au journal est
        réservé aux administrateurs nationaux MTE pour ces finalités. Les consultations du journal sont elles-mêmes enregistrées.
      </p>
    </div>
    <h2>Qu’est-ce qui nous autorise à traiter ces données ?</h2>
    <div class="fr-mb-2w">
      {{ appName }} traite des données à caractère personnel en se basant sur :<br />
      <ul>
        <li>
          L’exécution d’une mission d’intérêt public ou relevant de l’exercice de l’autorité publique dont est investi le responsable de
          traitement au sens de l’article 6-1 e) du RPGD.
        </li>
      </ul>
      Cette mission d’intérêt public ou relevant de l’exercice de l’autorité publique se traduit par :<br />
      <ul>
        <li>
          L’article 7 de la Charte de l’environnement, ayant valeur constitutionnelle, qui dispose que « toute personne a le droit, dans les
          conditions et les limites définies par la loi, d’accéder aux informations relatives à l’environnement détenues par les autorités
          publiques »
        </li>
        <li>
          L’article 7 du décret n° 2008-680 du 9 juillet 2008 portant organisation de l’administration centrale des ministères chargés de la
          transition écologique, de la cohésion des territoires et de la mer.
        </li>
      </ul>
    </div>
    <h2>Pendant combien de temps conservons-nous ces données ?</h2>
    <div class="fr-mb-2w">
      <div class="fr-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Type de données</th>
              <th scope="col">Durée de la conservation</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Données de contact : adresse e-mail, nom, prénom, administration et département où exerce l'agent</td>
              <td>2 ans à compter du dernier contact avec l’utilisateur</td>
            </tr>
            <tr>
              <td>Journal des actions et consultations</td>
              <td>2 ans à compter du dernier événement de l’opération, puis suppression automatique</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <h2>Quels droits avez-vous ?</h2>
    <div class="fr-mb-2w">
      Vous disposez :<br />
      <ul>
        <li>D’un droit d’information et d’un droit d’accès à vos données</li>
        <li>D’un droit de rectification</li>
        <li>D’un droit d’opposition</li>
        <li>D’un droit à la limitation du traitement</li>
        <li>D’un droit à l'effacement</li>
      </ul>
      Pour les exercer, contactez-nous à :
      <a class="fr-link" :title="email" :href="`mailto:${email}`"> {{ email }} </a><br /><br />
      Puisque ce sont des droits personnels, nous ne traiterons votre demande que si nous sommes en mesure de vous identifier. Dans le cas
      où nous ne parvenons pas à vous identifier, nous pouvons être amenés à vous demander une preuve de votre identité.}<br /><br />
      Pour vous aider dans votre démarche, vous trouverez un modèle de courrier élaboré par la CNIL ici :
      <a href="https://www.cnil.fr/fr/modele/courrier/exercer-son-droit-dacces" target="_blank" rel="external"
        >https://www.cnil.fr/fr/modele/courrier/exercer-son-droit-dacces</a
      ><br /><br />
      Nous nous engageons à vous répondre dans un délai raisonnable qui ne saurait dépasser 1 mois à compter de la réception de votre
      demande.
    </div>
    <h2>Qui va avoir accès à ces données ?</h2>
    <div class="fr-mb-2w">
      Les accès aux données sont strictement encadrés et juridiquement justifiés. Les personnes suivantes vont avoir accès aux données :<br />
      <ul>
        <li>
          Les membres du service numérique {{ appName }} qui ont besoin des données dans leurs missions ou qui y ont accès de fait
          (développeur, etc.).
        </li>
      </ul>
    </div>
    <h2>Quelles mesures de sécurité mettons-nous en place ?</h2>
    <div class="fr-mb-2w">
      Nous mettons en place plusieurs mesures pour sécuriser les données :<br />
      <ul>
        <li>Stockage des données en base de données</li>
        <li>Cloisonnement des données</li>
        <li>Mesures de traçabilité</li>
        <li>Surveillance</li>
        <li>Protection contre les virus, malwares et logiciels espions</li>
        <li>Protection des réseaux</li>
        <li>Sauvegarde</li>
        <li>Mesures restrictives limitant l’accès physiques aux données à caractère personnel</li>
      </ul>
    </div>
    <h2>Qui nous aide à traiter les données ?</h2>
    <div class="fr-mb-2w">
      Certaines des données sont envoyées à d’autres acteurs, appelés “sous-traitants de données”, pour qu’ils nous aident à les manipuler.
      Nous nous assurons qu’ils respectent strictement le RGPD et qu’ils apportent des garanties suffisantes en matière de sécurité.
      <div class="fr-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Partenaire</th>
              <th scope="col">Pays destinataire</th>
              <th scope="col">Traitement réalisé</th>
              <th scope="col">Garanties</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Scalingo</td>
              <td>France</td>
              <td>Hébergement du site</td>
              <td>
                <a href="https://scalingo.com/fr/contrat-gestion-traitements-donnees-personnelles" target="_blank" rel="external"
                  >https://scalingo.com/fr/contrat-gestion-traitements-donnees-personnelles</a
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
