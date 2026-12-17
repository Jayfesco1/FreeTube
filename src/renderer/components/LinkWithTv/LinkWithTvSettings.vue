<template>
  <FtSettingsSection :title="$t('LinkWithTv.Settings Title')">
    <FtFlexBox>
      <LinkWithTvCode />
    </FtFlexBox>
    <FtFlexBox>
      <FtToggleSwitch
        :label="$t('TvMode.Enable')"
        :default-value="isTvMode"
        :compact="true"
        :tooltip="$t('TvMode.Tooltip')"
        @change="setTvMode"
      />
    </FtFlexBox>
  </FtSettingsSection>
</template>

<script setup>
import FtFlexBox from '../ft-flex-box/ft-flex-box.vue'
import FtSettingsSection from '../FtSettingsSection/FtSettingsSection.vue'
import FtToggleSwitch from '../FtToggleSwitch/FtToggleSwitch.vue'
import LinkWithTvCode from './LinkWithTvCode.vue'
import { isTvMode, setTvMode } from '../../tv/tvMode'
</script>
