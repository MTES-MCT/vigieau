<script setup lang="ts">
import { ecosystemLinks, mandatoryLinks, ministryLogoText } from '../../data/institutional-layout';
const operatorImgSrc: string = '/logo_smgc_veolia.png'
const operatorImgAlt: string = 'SMGC et Veolia'
const operatorImgStyle: any = {
  'max-width': 'min(300px, 100%)'
};
const key = ref(0);
const runTimeConfig = useRuntimeConfig().public;
</script>

<template>
  <DsfrHeader :logo-text="ministryLogoText"
              :operatorImgSrc="operatorImgSrc"
              :operatorImgAlt="operatorImgAlt"
              :operatorImgStyle="operatorImgStyle"
              :key="key"
              :show-beta="runTimeConfig.domainName !== 'vigieau.gouv.fr' || runTimeConfig.domainProdNotActivated === 'true'"
              service-title="VigiEau">
  </DsfrHeader>
  <div class="fr-mb-8w">
    <div class="fr-container" v-if="runTimeConfig.appEnv !== 'prod'">
      <DsfrAlert title="Plateforme de développement"
                 description="Plateforme de développement, les données sont fictives. Si vous souhaitez accéder à la plateforme de production, allez sur https://vigieau.gouv.fr"
                 type="warning"
                 class="fr-my-2w"
                 :closeable="false"
      />
    </div>
    <slot/>
  </div>
  <DsfrFooter class="smgc-footer"
              :logo-text="ministryLogoText"
              :mandatoryLinks="mandatoryLinks"
              :operatorImgSrc="operatorImgSrc"
              :operatorImgAlt="operatorImgAlt"
              :operatorImgStyle="operatorImgStyle"
              :ecosystemLinks="ecosystemLinks">
  </DsfrFooter>
</template>

<style scoped lang="scss">
.smgc-footer :deep(.fr-footer__brand) {
  max-width: 100%;
}

.smgc-footer :deep(.fr-footer__brand-link) {
  min-width: 0;
}
</style>
