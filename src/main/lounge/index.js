import { app, ipcMain } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'fs'
import { dirname } from 'path'
import os from 'os'

import { IpcChannels } from '../../constants'
import { LoungeClient } from './LoungeClient'

/**
 * Registers everything needed by "Link with TV code". Kept separate from `main/index.js`
 * so that file only needs a single call.
 *
 * @param {{ getWindow: () => import('electron').BrowserWindow | undefined }} options
 */
export function registerLoungeHandlers({ getWindow }) {
  const storePath = `${app.getPath('userData')}/lounge.json`

  // screenId / screenIdSecret / deviceId are bearer credentials for this "TV": keep them out of logs.
  function readStore() {
    try {
      return JSON.parse(readFileSync(storePath, 'utf8'))
    } catch {
      return {}
    }
  }

  function writeStore(patch) {
    mkdirSync(dirname(storePath), { recursive: true })
    writeFileSync(storePath, JSON.stringify({ ...readStore(), ...patch }), { mode: 0o600 })
  }

  let status = 'stopped'
  const sendToRenderer = (channel, ...args) => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.send(channel, ...args)
  }

  const client = new LoungeClient({
    loadIdentity: () => {
      const { screenId = null, screenIdSecret = null, deviceId = null } = readStore()
      return { screenId, screenIdSecret, deviceId }
    },
    saveIdentity: (identity) => writeStore(identity),
    getScreenName: () => `${os.hostname() || 'Computer'} (FreeTube)`,
    onCommand: (item) => {
      const window = getWindow()
      // The phone usually casts while the app is in the background: bring it forward.
      if (window && !window.isDestroyed() && ['setPlaylist', 'getNowPlaying'].includes(item.name)) {
        if (window.isMinimized()) window.restore()
        window.show()
        window.focus()
      }
      sendToRenderer(IpcChannels.LOUNGE_COMMAND, item)
    },
    onStatus: (newStatus) => {
      status = newStatus
      sendToRenderer(IpcChannels.LOUNGE_STATUS, newStatus)
    }
  })

  function setEnabled(enabled) {
    writeStore({ enabled })
    if (enabled) {
      client.start()
    } else {
      client.stop()
    }
  }

  ipcMain.handle(IpcChannels.LOUNGE_GET_STATE, () => ({ enabled: readStore().enabled === true, status }))

  ipcMain.handle(IpcChannels.LOUNGE_SET_ENABLED, (_, enabled) => {
    setEnabled(enabled === true)
  })

  ipcMain.handle(IpcChannels.LOUNGE_GET_PAIRING_CODE, async () => {
    // A code is useless unless the receiver is listening
    if (readStore().enabled !== true) setEnabled(true)
    try {
      return { code: await client.fetchPairingCode() }
    } catch (error) {
      return { error: error?.message ?? String(error) }
    }
  })

  ipcMain.handle(IpcChannels.LOUNGE_RESET, async () => {
    client.resetIdentity()
  })

  ipcMain.on(IpcChannels.LOUNGE_POST_NOW_PLAYING, (_, videoId, positionMs, durationMs) => {
    client.postNowPlaying(videoId, positionMs, durationMs)
  })

  ipcMain.on(IpcChannels.LOUNGE_POST_STATE, (_, positionMs, durationMs, isPlaying) => {
    client.postState(positionMs, durationMs, isPlaying)
  })

  ipcMain.on(IpcChannels.LOUNGE_POST_VOLUME, (_, volume, muted) => {
    client.postVolume(volume, muted)
  })

  app.on('before-quit', () => { client.stop() })

  // net.fetch is only usable once the app is ready
  if (readStore().enabled === true) {
    app.whenReady().then(() => client.start())
  }
}
