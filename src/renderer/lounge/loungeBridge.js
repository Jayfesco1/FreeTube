import router from '../router/index'
import { showToast } from '../helpers/utils'
import { getPlayerVideo, handleDpad } from '../tv/tvMode'

// Connects the main-process Lounge client to the app:
//   phone → app: `setPlaylist`, `play`, `seekTo`, ... are turned into router navigation and <video> control
//   app → phone: media events on the player are reported back so the phone's UI stays in sync

const REPORT_DEBOUNCE_MS = 250

let installed = false
let phoneConnected = false
let reportTimer
let lastSelfVolumeChange = 0

function currentVideoId() {
  const route = router.currentRoute.value
  return route.path.startsWith('/watch/') ? String(route.params.id) : null
}

function snapshot() {
  const video = getPlayerVideo()
  const videoId = currentVideoId()
  if (!video || !videoId) return null

  const duration = Number.isFinite(video.duration) ? video.duration : 0
  return {
    videoId,
    positionMs: Math.round(video.currentTime * 1000),
    durationMs: Math.round(duration * 1000),
    isPlaying: !video.paused && !video.ended,
    volume: Math.round(video.volume * 100),
    muted: video.muted
  }
}

function reportNowPlaying() {
  const s = snapshot()
  if (!s) return
  window.ftElectron.loungePostNowPlaying(s.videoId, s.positionMs, s.durationMs)
  window.ftElectron.loungePostState(s.positionMs, s.durationMs, s.isPlaying)
}

function reportState() {
  const s = snapshot()
  if (s) window.ftElectron.loungePostState(s.positionMs, s.durationMs, s.isPlaying)
}

/** The latest state wins: coalesce bursts of media events. */
function scheduleReport(fn) {
  clearTimeout(reportTimer)
  reportTimer = setTimeout(fn, REPORT_DEBOUNCE_MS)
}

function secondsToInt(value) {
  const n = Math.floor(parseFloat(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

function sendKey(key, shiftKey = false) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }))
}

function openVideo({ videoId, listId, currentTime }) {
  if (!videoId) return
  const timestamp = secondsToInt(currentTime)

  if (currentVideoId() === videoId) {
    // same video already open: just seek, then confirm to the phone
    const video = getPlayerVideo()
    if (video && timestamp > 0) video.currentTime = timestamp
    reportNowPlaying()
    return
  }

  const query = {}
  if (timestamp > 0) query.timestamp = String(timestamp)
  if (listId) query.playlistId = listId
  router.push({ path: `/watch/${videoId}`, query })
}

function applyVolume(video, { volume, delta }) {
  const parsedDelta = parseInt(delta)
  const parsedVolume = parseInt(volume)
  const current = Math.round(video.volume * 100)

  const target = Number.isFinite(parsedDelta) && parsedDelta !== -1
    ? current + parsedDelta
    : parsedVolume
  if (!Number.isFinite(target)) return

  lastSelfVolumeChange = Date.now()
  video.muted = false
  video.volume = Math.min(100, Math.max(0, target)) / 100
  window.ftElectron.loungePostVolume(Math.round(video.volume * 100), false)
}

/** @param {{ name: string, payload: any }} item */
function handleCommand({ name, payload }) {
  const params = payload && typeof payload === 'object' ? payload : {}
  const video = getPlayerVideo()

  // any real command means a phone is attached (state posts are pointless otherwise)
  if (!['noop', 'c', 'S', 'loungeStatus', 'remoteDisconnected'].includes(name)) phoneConnected = true

  switch (name) {
    case 'remoteConnected':
      showToast(`${params.name ?? 'Phone'} connected`)
      break
    case 'remoteDisconnected':
      phoneConnected = false
      showToast(`${params.name ?? 'Phone'} disconnected`)
      break
    case 'getNowPlaying':
      reportNowPlaying()
      break
    case 'setPlaylist':
      openVideo(params)
      break
    case 'updatePlaylist':
    case 'loungeStatus':
    case 'noop':
    case 'c':
    case 'S':
      break
    case 'play':
      video?.play()
      break
    case 'pause':
      video?.pause()
      break
    case 'seekTo':
      if (video) video.currentTime = parseFloat(params.newTime) || 0
      break
    case 'next':
      sendKey('N', true) // FreeTube's "skip to next video" shortcut
      break
    case 'previous':
      sendKey('P', true)
      break
    case 'stopVideo':
      if (currentVideoId()) router.back()
      break
    case 'setVolume':
      if (video) applyVolume(video, params)
      break
    case 'dpadCommand':
      handleDpad(params.key)
      break
    case 'voiceCommand':
    case 'setSubtitlesTrack':
      // not supported yet
      break
    default:
      break
  }
}

function handleMediaEvent(event) {
  const target = event.target
  if (!phoneConnected || !(target instanceof HTMLVideoElement) || !target.classList.contains('player')) return

  switch (event.type) {
    case 'loadedmetadata':
      scheduleReport(reportNowPlaying)
      break
    case 'volumechange':
      // ignore echoes of volume changes the phone caused
      if (Date.now() - lastSelfVolumeChange > 1000) {
        window.ftElectron.loungePostVolume(Math.round(target.volume * 100), target.muted)
      }
      break
    default: // play, pause, seeked, ended
      scheduleReport(reportState)
  }
}

/** Call once at app start (Electron only). */
export function initLoungeBridge() {
  if (installed || !process.env.IS_ELECTRON) return
  installed = true

  window.ftElectron.loungeOnCommand(handleCommand)

  // media events don't bubble, so listen in the capture phase
  for (const type of ['loadedmetadata', 'play', 'pause', 'seeked', 'ended', 'volumechange']) {
    document.addEventListener(type, handleMediaEvent, true)
  }
}
