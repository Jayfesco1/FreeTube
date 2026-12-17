import { ref } from 'vue'

// Shared reactive state for the "Link with TV code" UI (settings section and TV home).

export const loungeEnabled = ref(false)
/** @type {import('vue').Ref<'stopped' | 'connecting' | 'listening' | 'error'>} */
export const loungeStatus = ref('stopped')

let listening = false

export async function refreshLoungeState() {
  if (!process.env.IS_ELECTRON) return

  if (!listening) {
    listening = true
    window.ftElectron.loungeOnStatus((status) => { loungeStatus.value = status })
  }

  const state = await window.ftElectron.loungeGetState()
  loungeEnabled.value = state.enabled
  loungeStatus.value = state.status
}

/** @param {boolean} enabled */
export async function setLoungeEnabled(enabled) {
  await window.ftElectron.loungeSetEnabled(enabled)
  loungeEnabled.value = enabled
}

/** @returns {Promise<{ code?: string, error?: string }>} */
export async function requestPairingCode() {
  const result = await window.ftElectron.loungeGetPairingCode()
  if (result.code) loungeEnabled.value = true
  return result
}

export async function removeAllLinkedDevices() {
  await window.ftElectron.loungeReset()
}
