<template>
  <div class="linkWithTv">
    <FtToggleSwitch
      :label="$t('LinkWithTv.Enable')"
      :default-value="loungeEnabled"
      :compact="true"
      @change="toggleEnabled"
    />
    <p class="status">
      {{ statusText }}
    </p>
    <div
      v-if="code"
      class="codeBlock"
    >
      <p class="instructions">
        {{ $t('LinkWithTv.Instructions') }}
      </p>
      <p
        class="code"
        dir="ltr"
      >
        {{ code }}
      </p>
    </div>
    <p
      v-if="error"
      class="error"
    >
      {{ error }}
    </p>
    <div class="buttons">
      <FtButton
        :label="code ? $t('LinkWithTv.New Code') : $t('LinkWithTv.Show Code')"
        :icon="['fas', 'link']"
        @click="showCode"
      />
      <FtButton
        :label="$t('LinkWithTv.Remove All Devices')"
        :text-color="null"
        :background-color="null"
        @click="removeDevices"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FtButton from '../FtButton/FtButton.vue'
import FtToggleSwitch from '../FtToggleSwitch/FtToggleSwitch.vue'
import {
  loungeEnabled,
  loungeStatus,
  refreshLoungeState,
  removeAllLinkedDevices,
  requestPairingCode,
  setLoungeEnabled
} from '../../lounge/useLounge'
import { showToast } from '../../helpers/utils'

const { t } = useI18n()

const code = ref('')
const error = ref('')

const statusText = computed(() => {
  if (!loungeEnabled.value) return t('LinkWithTv.Status.Disabled')
  switch (loungeStatus.value) {
    case 'listening': return t('LinkWithTv.Status.Listening')
    case 'connecting': return t('LinkWithTv.Status.Connecting')
    case 'error': return t('LinkWithTv.Status.Error')
    default: return t('LinkWithTv.Status.Disabled')
  }
})

onMounted(refreshLoungeState)

async function toggleEnabled(value) {
  await setLoungeEnabled(value)
  if (!value) code.value = ''
}

async function showCode() {
  error.value = ''
  const result = await requestPairingCode()
  if (result.code) {
    code.value = result.code
  } else {
    code.value = ''
    error.value = t('LinkWithTv.Code Error')
  }
}

async function removeDevices() {
  await removeAllLinkedDevices()
  code.value = ''
  showToast(t('LinkWithTv.Devices Removed'))
}

defineExpose({ showCode })
</script>

<style scoped>
.linkWithTv {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.status {
  margin: 0;
  opacity: 0.8;
}

.codeBlock {
  text-align: center;
}

.instructions {
  margin-block: 0 8px;
}

.code {
  margin: 0;
  font-size: 2.6em;
  font-weight: bold;
  letter-spacing: 0.08em;
  font-variant-numeric: tabular-nums;
  user-select: all;
}

.error {
  margin: 0;
  color: var(--favorite-icon-color, red);
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
</style>
