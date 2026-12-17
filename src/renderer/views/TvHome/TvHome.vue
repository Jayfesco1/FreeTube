<template>
  <div class="tvHome">
    <h1 class="tvTitle">
      FreeTube
    </h1>
    <div class="tiles">
      <button
        v-for="tile in tiles"
        :key="tile.id"
        class="tile"
        :class="{ active: tile.id === 'link' && showLink }"
        @click="tile.action"
      >
        <FontAwesomeIcon
          class="tileIcon"
          :icon="tile.icon"
        />
        <span class="tileLabel">{{ tile.label }}</span>
      </button>
    </div>
    <form
      class="tvSearch"
      @submit.prevent="search"
    >
      <input
        v-model="query"
        class="tvSearchInput"
        type="search"
        :placeholder="$t('TvMode.Search')"
        :aria-label="$t('TvMode.Search')"
      >
    </form>
    <div
      v-if="showLink"
      class="linkPanel"
    >
      <LinkWithTvCode ref="linkRef" />
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'

import LinkWithTvCode from '../../components/LinkWithTv/LinkWithTvCode.vue'
import { setTvMode } from '../../tv/tvMode'

const { t } = useI18n()
const router = useRouter()

const query = ref('')
const showLink = ref(false)
const linkRef = useTemplateRef('linkRef')

async function toggleLink() {
  showLink.value = !showLink.value
  if (showLink.value) {
    await nextTick()
    linkRef.value?.showCode()
  }
}

function search() {
  const text = query.value.trim()
  if (text.length > 0) router.push({ path: `/search/${encodeURIComponent(text)}` })
}

const tiles = computed(() => [
  { id: 'subscriptions', label: t('Subscriptions.Subscriptions'), icon: ['fas', 'rss'], action: () => router.push('/subscriptions') },
  ...(process.env.SUPPORTS_LOCAL_API
    ? [{ id: 'trending', label: t('Trending.Trending'), icon: ['fas', 'fire'], action: () => router.push('/trending') }]
    : []),
  { id: 'popular', label: t('Most Popular'), icon: ['fas', 'heart'], action: () => router.push('/popular') },
  { id: 'playlists', label: t('User Playlists.Your Playlists'), icon: ['fas', 'bookmark'], action: () => router.push('/userplaylists') },
  { id: 'history', label: t('History.History'), icon: ['fas', 'history'], action: () => router.push('/history') },
  { id: 'link', label: t('LinkWithTv.Tile'), icon: ['fas', 'link'], action: toggleLink },
  { id: 'settings', label: t('Settings.Settings'), icon: ['fas', 'sliders-h'], action: () => router.push('/settings') },
  { id: 'exit', label: t('TvMode.Exit'), icon: ['fas', 'display'], action: () => setTvMode(false) }
])
</script>

<style scoped>
.tvHome {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 32px;
  padding-block: 24px;
}

.tvTitle {
  margin: 0;
  font-size: 2.4em;
}

.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 24px;
  inline-size: min(1100px, 92%);
}

.tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  min-block-size: 150px;
  padding: 20px;
  border: 3px solid transparent;
  border-radius: 14px;
  background-color: var(--card-bg-color);
  color: var(--primary-text-color);
  font-size: 1.2em;
  cursor: pointer;
}

.tile:focus-visible,
.tile:hover,
.tile.active {
  border-color: var(--accent-color);
  outline: none;
  transform: scale(1.06);
}

.tileIcon {
  font-size: 2.2em;
}

.tvSearch {
  inline-size: min(700px, 92%);
}

.tvSearchInput {
  box-sizing: border-box;
  inline-size: 100%;
  padding: 14px 18px;
  border: 3px solid transparent;
  border-radius: 14px;
  background-color: var(--card-bg-color);
  color: var(--primary-text-color);
  font-size: 1.2em;
}

.tvSearchInput:focus {
  border-color: var(--accent-color);
  outline: none;
}

.linkPanel {
  padding: 24px 32px;
  border-radius: 14px;
  background-color: var(--card-bg-color);
}
</style>
