import { net } from 'electron'
import { randomUUID } from 'crypto'

// YouTube "Lounge" (MDX) receiver implementation: lets the YouTube phone app
// "Link with TV code" and remote-control FreeTube.
//
// Unofficial, undocumented protocol, written from the public description of how
// other receivers behave. It has not been verified against live YouTube servers.

const BASE = 'https://www.youtube.com/api/lounge'
const APP = 'lb-v4'
const BIND_QUERY = {
  device: 'LOUNGE_SCREEN',
  theme: 'cl',
  capabilities: 'dsp,mic,dpa',
  mdxVersion: '2',
  VER: '8',
  v: '2',
  t: '1',
  app: APP,
  AID: '42',
  zx: 'xxxxxxxxxxxx'
}
const TOKEN_TTL_MS = 30 * 60 * 1000
const RECONNECT_DELAY_MS = 3000
const STREAM_IDLE_TIMEOUT_MS = 60 * 1000
const USER_AGENT = 'Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7233; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/88.0.4324.152 Safari/537.36 Cobalt/Version'

/**
 * @typedef {{ index: number, name: string, payload: any }} LoungeItem
 * @typedef {{ screenId: string|null, screenIdSecret: string|null, deviceId: string|null }} LoungeIdentity
 */

export class LoungeClient {
  /**
   * @param {object} options
   * @param {() => LoungeIdentity} options.loadIdentity
   * @param {(identity: LoungeIdentity) => void} options.saveIdentity
   * @param {() => string} options.getScreenName
   * @param {(item: LoungeItem) => void} options.onCommand
   * @param {(status: string) => void} [options.onStatus]
   */
  constructor({ loadIdentity, saveIdentity, getScreenName, onCommand, onStatus }) {
    this.loadIdentity = loadIdentity
    this.saveIdentity = saveIdentity
    this.getScreenName = getScreenName
    this.onCommand = onCommand
    this.onStatus = onStatus ?? (() => {})

    this.identity = loadIdentity()
    this.token = null
    this.tokenAt = 0
    this.sid = null
    this.gsid = null
    this.ctt = null
    this.listId = null
    this.currentIndex = null
    this.ofs = 0

    this.running = false
    this.abort = null
    this.loopPromise = null
    this.postChain = Promise.resolve()
  }

  // ---------------------------------------------------------------- lifecycle

  start() {
    if (this.running) return
    this.running = true
    this.loopPromise = this.#loop()
  }

  async stop() {
    this.running = false
    this.abort?.abort()
    this.sid = null
    this.gsid = null
    await this.loopPromise?.catch(() => {})
    this.loopPromise = null
    this.onStatus('stopped')
  }

  /** Forget this screen. Every phone paired with it is orphaned. */
  resetIdentity() {
    this.identity = { screenId: null, screenIdSecret: null, deviceId: null }
    this.saveIdentity(this.identity)
    this.token = null
    this.sid = null
    this.gsid = null
    this.abort?.abort() // makes the loop rebind with a fresh identity
  }

  // --------------------------------------------------------------- identity

  #deviceId() {
    if (!this.identity.deviceId) {
      this.identity.deviceId = randomUUID()
      this.saveIdentity(this.identity)
    }
    return this.identity.deviceId
  }

  #secretParams() {
    return this.identity.screenIdSecret
      ? { screenIdSecret: this.identity.screenIdSecret, enforce_screen_id_secret_validation: 'true' }
      : {}
  }

  async #ensureToken() {
    if (this.token && Date.now() - this.tokenAt < TOKEN_TTL_MS) return

    if (!this.identity.screenId) {
      // Ask for a secret too; older server behaviour answers with a bare string.
      const raw = (await this.#get(`${BASE}/pairing/generate_screen_id`, { enable_screen_id_secret_generation: 'true' })).trim()
      let screenId = raw
      let screenIdSecret = null
      if (raw.startsWith('{')) {
        const json = JSON.parse(raw)
        screenId = json.screenId
        screenIdSecret = json.screenIdSecret ?? null
      }
      if (!screenId) throw new Error('generate_screen_id returned no screen id')
      this.identity.screenId = screenId
      this.identity.screenIdSecret = screenIdSecret
      this.saveIdentity(this.identity)
    }

    const body = await this.#post(`${BASE}/pairing/get_lounge_token_batch`, {
      screen_ids: this.identity.screenId,
      ...this.#secretParams()
    })
    const screen = JSON.parse(body).screens?.[0]
    if (!screen?.loungeToken) throw new Error('get_lounge_token_batch returned no token')
    this.token = screen.loungeToken
    this.tokenAt = Date.now()
  }

  /**
   * @returns {Promise<string>} the pairing code formatted in groups of three digits
   */
  async fetchPairingCode() {
    await this.#ensureToken()
    const body = await this.#post(`${BASE}/pairing/get_pairing_code`, {
      lounge_token: this.token,
      screen_id: this.identity.screenId,
      screen_name: this.getScreenName(),
      access_type: 'permanent',
      app: APP,
      device_id: this.#deviceId(),
      qr: '1',
      ...this.#secretParams()
    }, { ctx: 'pair' })

    // Older responses are JSON {"code": "..."}, newer ones plain digits: accept both.
    const digits = /"code"\s*:\s*"?(\d+)/.exec(body)?.[1] ?? /^\s*(\d+)\s*$/.exec(body)?.[1]
    if (!digits) throw new Error('Unexpected pairing code response')

    // Force the session loop to rebind so the new pairing is picked up.
    this.token = null
    this.abort?.abort()
    return digits.replaceAll(/(\d{3})(?=\d)/g, '$1 ')
  }

  // ------------------------------------------------------------ session loop

  async #loop() {
    while (this.running) {
      try {
        this.onStatus('connecting')
        await this.#ensureToken()
        if (await this.#openSession()) {
          this.onStatus('listening')
          await this.#stream()
        }
      } catch (error) {
        if (!this.running) break
        this.onStatus('error')
        console.error('[lounge]', error?.message ?? error)
      }
      this.sid = null
      this.gsid = null
      if (!this.running) break
      await new Promise(resolve => setTimeout(resolve, RECONNECT_DELAY_MS))
    }
  }

  #bindUrl(rid, extra = {}) {
    const url = new URL(`${BASE}/bc/bind`)
    const params = {
      ...BIND_QUERY,
      RID: rid,
      name: this.getScreenName(),
      id: this.#deviceId(),
      loungeIdToken: this.token,
      ...this.#secretParams(),
      ...extra
    }
    for (const [key, value] of Object.entries(params)) {
      if (value != null) url.searchParams.set(key, value)
    }
    return url.toString()
  }

  async #openSession() {
    const resp = await this.#postRaw(this.#bindUrl('1337'), { count: '0' })
    const items = parseFrame(resp)
    if (items.length === 0) {
      this.token = null // expired token or requesting too often
      return false
    }
    for (const item of items) {
      if (item.name === 'c') this.sid = typeof item.payload === 'string' ? item.payload : item.payload?.[0] ?? null
      if (item.name === 'S') this.gsid = typeof item.payload === 'string' ? item.payload : item.payload?.[0] ?? null
    }
    return this.sid != null && this.gsid != null
  }

  async #stream() {
    this.abort = new AbortController()
    const url = this.#bindUrl('rpc', { CI: '0', SID: this.sid, gsessionid: this.gsid })

    let idleTimer
    const resetIdle = () => {
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => this.abort.abort(), STREAM_IDLE_TIMEOUT_MS)
    }

    try {
      resetIdle()
      const response = await net.fetch(url, { signal: this.abort.signal })
      if (!response.ok || !response.body) throw new Error(`stream HTTP ${response.status}`)

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let pending = ''
      let buffer = ''

      while (this.running) {
        const { value, done } = await reader.read()
        if (done) break
        resetIdle()
        if (!this.token) break // restart signal (e.g. a pairing code was just fetched)

        pending += value
        let newline
        while ((newline = pending.indexOf('\n')) !== -1) {
          const line = pending.slice(0, newline).replace(/\r$/, '')
          pending = pending.slice(newline + 1)
          buffer += line + '\n'
          // A frame ends with a line holding just `]`; also accept any buffer that already parses completely.
          if (line.trimEnd().endsWith(']')) {
            const items = parseFrame(buffer, true)
            if (items) {
              this.#dispatch(items)
              buffer = ''
            }
          }
        }
      }
    } catch (error) {
      // aborts (idle timeout, restart, stop) are routine
      if (error?.name !== 'AbortError') throw error
    } finally {
      clearTimeout(idleTimer)
    }
  }

  #dispatch(items) {
    for (const item of items) {
      const p = item.payload
      if (p && typeof p === 'object') {
        if (p.ctt) this.ctt = p.ctt
        if (p.listId) this.listId = p.listId
        if (p.currentIndex != null) this.currentIndex = String(p.currentIndex)
      }
      try {
        this.onCommand(item)
      } catch (error) {
        console.error('[lounge] command handler failed', error)
      }
    }
  }

  // ---------------------------------------------------------- outbound state

  /**
   * Posts are serialised and the sequence counter is only advanced when they are sent.
   * @param {string} name
   * @param {Record<string, string|number|null>} fields
   */
  #postCommand(name, fields) {
    if (!this.sid || !this.gsid || !this.token) return
    const sid = this.sid
    const gsid = this.gsid
    const body = { count: '1', ofs: String(this.ofs++), req0__sc: name }
    for (const [key, value] of Object.entries(fields)) {
      if (value != null) body[`req0_${key}`] = String(value)
    }
    this.postChain = this.postChain
      .then(() => this.#postRaw(this.#bindUrl('1337', { SID: sid, gsessionid: gsid }), body))
      .catch((error) => { console.error('[lounge] post failed', error?.message ?? error) })
  }

  #timeFields(positionMs, durationMs) {
    const fields = { loadedTime: '0', seekableStartTime: '0' }
    if (positionMs >= 0) fields.currentTime = positionMs / 1000
    if (durationMs > 0) {
      fields.duration = durationMs / 1000
      fields.seekableEndTime = durationMs / 1000
    }
    return fields
  }

  postNowPlaying(videoId, positionMs, durationMs) {
    this.#postCommand('nowPlaying', {
      ...this.#timeFields(positionMs, durationMs),
      state: '3',
      videoId,
      ctt: this.ctt,
      listId: this.listId,
      currentIndex: this.currentIndex
    })
  }

  postState(positionMs, durationMs, isPlaying) {
    const position = Math.abs(positionMs) // live streams report negative positions
    if (durationMs > 0 && position <= durationMs) {
      this.#postCommand('onStateChange', {
        ...this.#timeFields(position, durationMs),
        state: isPlaying ? '1' : '2',
        cpn: 'foo'
      })
    }
  }

  postVolume(volume, muted = false) {
    if (volume >= 0) this.#postCommand('onVolumeChanged', { volume, muted: String(muted) })
  }

  // -------------------------------------------------------------------- http

  async #get(url, query = {}) {
    const u = new URL(url)
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v)
    const response = await net.fetch(u.toString(), { headers: this.#headers() })
    if (!response.ok) throw new Error(`GET ${u.pathname} → ${response.status}`)
    return await response.text()
  }

  async #post(url, form, query = {}) {
    const u = new URL(url)
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v)
    return await this.#postRaw(u.toString(), form)
  }

  async #postRaw(url, form) {
    const response = await net.fetch(url, {
      method: 'POST',
      headers: { ...this.#headers(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(Object.entries(form).filter(([, v]) => v != null)).toString()
    })
    // A rejected bind (expired token etc.) is handled by the caller treating the body as empty.
    if (!response.ok && response.status !== 400 && response.status !== 410) {
      throw new Error(`POST ${new URL(url).pathname} → ${response.status}`)
    }
    return response.ok ? await response.text() : ''
  }

  #headers() {
    return { 'User-Agent': USER_AGENT, Referer: 'https://www.youtube.com/tv' }
  }
}

/**
 * A frame is an optional length line followed by a JSON array of `[index, [name, payload?]]`.
 * @param {string} raw
 * @param {boolean} [nullOnInvalid] return `null` instead of `[]` when the text is not (yet) valid JSON
 * @returns {LoungeItem[] | null}
 */
export function parseFrame(raw, nullOnInvalid = false) {
  const invalid = nullOnInvalid ? null : []
  const lines = raw.split('\n')
  let first = 0
  while (first < lines.length && /^\s*\d*\s*$/.test(lines[first])) first++ // length prefix / blank lines
  const json = lines.slice(first).join('\n').trim()
  if (!json) return invalid

  let array
  try {
    array = JSON.parse(json)
  } catch {
    return invalid
  }
  if (!Array.isArray(array)) return invalid

  return array
    .filter(entry => Array.isArray(entry) && Array.isArray(entry[1]))
    .map(entry => ({ index: entry[0], name: String(entry[1][0]), payload: entry[1][1] }))
}
