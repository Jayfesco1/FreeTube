import { ref, watch } from 'vue'

import './tvMode.css'
import router from '../router/index'
import store from '../store/index'

// "TV mode": a 10-foot UI driven by arrow keys / a remote control.
// Everything lives here and in `views/TvHome`; the rest of the app is only touched through
// a body class (`tvMode`), the zoom factor and the key handling below.

const STORAGE_KEY = 'ft-tv-mode'
const TV_ZOOM_FACTOR = 1.4

export const isTvMode = ref(localStorage.getItem(STORAGE_KEY) === 'true')

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',')

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'email', 'password', 'number', 'tel'])

/** @returns {HTMLVideoElement | null} */
export function getPlayerVideo() {
  return document.querySelector('video.player')
}

function applyZoom(enabled) {
  if (!process.env.IS_ELECTRON) return
  const base = (store.getters.getUiScale ?? 100) / 100
  window.ftElectron.setZoomFactor(enabled ? base * TV_ZOOM_FACTOR : base)
}

function applyBodyClass(enabled) {
  document.body.classList.toggle('tvMode', enabled)
}

export function setTvMode(enabled) {
  isTvMode.value = enabled
  localStorage.setItem(STORAGE_KEY, String(enabled))
  applyBodyClass(enabled)
  applyZoom(enabled)

  if (enabled) {
    store.dispatch('showOutlines')
    if (!document.fullscreenElement) {
      // may be refused without recent user activation; harmless
      document.documentElement.requestFullscreen?.().catch(() => {})
    }
    router.push('/tv')
  } else {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    if (router.currentRoute.value.path === '/tv') router.push('/')
  }
}

// ------------------------------------------------------------ spatial navigation

function isVisible(element) {
  if (element.closest('[inert]')) return false
  const rect = element.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return false
  const style = getComputedStyle(element)
  return style.visibility !== 'hidden' && style.display !== 'none'
}

function candidates() {
  // when a prompt/dialog is open, stay inside it
  const root = document.querySelector('dialog[open], [role="dialog"]') ?? document
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(isVisible)
}

/**
 * @param {'UP' | 'DOWN' | 'LEFT' | 'RIGHT'} direction
 * @returns {boolean} whether focus moved
 */
export function moveFocus(direction) {
  const list = candidates()
  if (list.length === 0) return false

  const current = document.activeElement
  if (!current || current === document.body || !list.includes(current)) {
    list[0].focus({ preventScroll: false })
    return true
  }

  const from = current.getBoundingClientRect()
  const fx = from.left + from.width / 2
  const fy = from.top + from.height / 2

  let best = null
  let bestScore = Infinity

  for (const element of list) {
    if (element === current) continue
    const rect = element.getBoundingClientRect()
    const dx = rect.left + rect.width / 2 - fx
    const dy = rect.top + rect.height / 2 - fy

    let primary
    let orthogonal
    switch (direction) {
      case 'UP': primary = -dy; orthogonal = Math.abs(dx); break
      case 'DOWN': primary = dy; orthogonal = Math.abs(dx); break
      case 'LEFT': primary = -dx; orthogonal = Math.abs(dy); break
      default: primary = dx; orthogonal = Math.abs(dy)
    }
    if (primary <= 1) continue // not in that direction

    const score = primary + orthogonal * 2.5
    if (score < bestScore) {
      best = element
      bestScore = score
    }
  }

  if (!best) return false
  best.focus()
  best.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
  return true
}

function activate(element) {
  if (!element || element === document.body) return
  if (element instanceof HTMLInputElement && element.type === 'checkbox') {
    element.click()
  } else if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
    element.click()
  }
}

/**
 * Entry point for both the keyboard handler and the phone's D-pad (`dpadCommand`).
 * @param {'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'ENTER' | 'BACK'} key
 */
export function handleDpad(key) {
  store.dispatch('showOutlines')

  const video = getPlayerVideo()
  const onWatchPage = router.currentRoute.value.path.startsWith('/watch/')

  if (onWatchPage && video) {
    // Playing a video: the D-pad drives the player
    switch (key) {
      case 'LEFT': video.currentTime = Math.max(0, video.currentTime - 10); return
      case 'RIGHT': video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 10); return
      case 'UP': video.volume = Math.min(1, video.volume + 0.05); return
      case 'DOWN': video.volume = Math.max(0, video.volume - 0.05); return
      case 'ENTER': video.paused ? video.play() : video.pause(); return
      case 'BACK': router.back(); return
    }
  }

  switch (key) {
    case 'ENTER': activate(document.activeElement); break
    case 'BACK': router.back(); break
    default: moveFocus(key)
  }
}

const KEY_TO_DPAD = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT'
}

function isTextEntry(element) {
  return element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(element.type)) ||
    element?.isContentEditable
}

/** @param {KeyboardEvent} event */
function onKeyDown(event) {
  if (!isTvMode.value || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return

  const target = event.target
  const dpadKey = KEY_TO_DPAD[event.key]

  // on the watch page the player's own keyboard shortcuts stay in charge
  if (router.currentRoute.value.path.startsWith('/watch/') && (dpadKey || event.key === 'Enter')) {
    if (!(target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement)) return
  }

  if (dpadKey) {
    // let people type and use <select>/<input type=range>
    if (isTextEntry(target)) {
      if (dpadKey === 'LEFT' || dpadKey === 'RIGHT') return
    } else if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type === 'range')) {
      if (dpadKey === 'LEFT' || dpadKey === 'RIGHT') return
    }
    if (moveFocus(dpadKey)) event.preventDefault()
    store.dispatch('showOutlines')
  } else if ((event.key === 'Escape' || event.key === 'BrowserBack' || event.key === 'GoBack') && !isTextEntry(target)) {
    if (document.fullscreenElement && router.currentRoute.value.path.startsWith('/watch/')) return // leaves fullscreen first
    event.preventDefault()
    router.back()
  }
}

// -------------------------------------------------------------------- idle cursor

let cursorTimer
function onMouseMove() {
  document.body.classList.remove('tvCursorHidden')
  clearTimeout(cursorTimer)
  cursorTimer = setTimeout(() => {
    if (isTvMode.value) document.body.classList.add('tvCursorHidden')
  }, 3000)
}

let installed = false
/** Call once at app start. */
export function initTvMode() {
  if (installed) return
  installed = true

  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('mousemove', onMouseMove)

  applyBodyClass(isTvMode.value)
  // App.vue's theme updater rewrites body.className; keep our class afterwards
  new MutationObserver(() => {
    if (isTvMode.value !== document.body.classList.contains('tvMode')) applyBodyClass(isTvMode.value)
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] })

  applyZoom(isTvMode.value)
  // The UI scale setting overrides the zoom factor when it changes
  watch(() => store.getters.getUiScale, () => applyZoom(isTvMode.value))

  if (isTvMode.value && router.currentRoute.value.path === '/') {
    router.replace('/tv')
  }
}
