<template>
  <MapListLayout
    :items="filteredEvents"
    :loading="eventStore.loading"
    :empty-text="$t('home.noEvents')"
  >
    <template #map>
      <EventMap :events="filteredEvents" />
    </template>
    <template #filters>
      <q-btn
        flat
        dense
        color="primary"
        icon="my_location"
        :label="$t('home.findNearMe')"
        @click="geolocate"
      />
      <q-space />
      <StatusFilterSegment v-model="selectedType" :options="typeOptions" />
    </template>
    <template #items>
      <BaseList :items="filteredEvents" :loading="eventStore.loading" @load-more="loadMore">
        <template #item="{ item }">
          <EventRow :to="eventRoute(item)">
            <q-badge :color="eventColor(item.type)" class="q-mr-sm">{{ item.type }}</q-badge>
            <StatusBadge :status="item.status" class="q-mr-sm" />
            <div class="event-row__name">{{ item.name || item.type }}</div>
            <q-space />
            <div class="event-row__time">{{ formatRelative(item.scheduled_at) }}</div>
          </EventRow>
        </template>
      </BaseList>
    </template>
  </MapListLayout>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import StatusBadge from '@/components/atoms/StatusBadge.vue';
import EventRow from '@/components/molecules/EventRow.vue';
import StatusFilterSegment from '@/components/molecules/StatusFilterSegment.vue';
import BaseList from '@/components/organisms/BaseList.vue';
import EventMap from '@/components/organisms/home/EventMap.vue';
import { useFormatDate } from '@/composables/useFormatDate';
import { usePageMeta } from '@/composables/usePageMeta';
import MapListLayout from '@/layouts/MapListLayout.vue';
import { eventColor } from '@/lib/colors';
import { eventRoute } from '@/lib/router';
import { useEventStore } from '@/stores/useEventStore';

usePageMeta({ titleKey: 'meta.home', descKey: 'meta.homeDesc' });

const { t } = useI18n();
const { formatRelative } = useFormatDate();
const eventStore = useEventStore();
const selectedType = ref<string>('');
const userLocation = ref<{ lat: number; lng: number } | null>(null);

const typeOptions = computed(() => [
  { label: t('event.all'), value: '' },
  { label: t('nav.matches'), value: 'match' },
  { label: t('nav.trading'), value: 'trading' },
  { label: t('nav.tournaments'), value: 'tournament' },
]);

const filteredEvents = computed(() => {
  const events = eventStore.items;
  const byType = !selectedType.value
    ? [...events]
    : events.filter((e) => e.type === selectedType.value);

  if (!userLocation.value) return byType;

  const origin = userLocation.value;
  return byType
    .map((event) => ({
      event,
      distance: distanceKm(origin.lat, origin.lng, Number(event.lat), Number(event.lng)),
    }))
    .sort((a, b) => a.distance - b.distance)
    .map((entry) => entry.event);
});

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return Number.POSITIVE_INFINITY;
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function filterParams(): Record<string, string> | undefined {
  return selectedType.value ? { type: selectedType.value } : undefined;
}

function geolocate() {
  if (!('geolocation' in navigator)) return;
  navigator.geolocation.getCurrentPosition(
    (position) => {
      userLocation.value = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };
    },
    () => {
      userLocation.value = null;
    },
  );
}

function loadMore(_index: number, done: (stop?: boolean) => void) {
  void eventStore.loadMore().then(() => done(!eventStore.hasMore));
}

watch(selectedType, () => {
  void eventStore.list(filterParams());
});

onMounted(() => {
  void eventStore.list();
});
</script>

<style scoped>
.event-row__name {
  font-weight: 600;
  font-size: 0.875rem;
}

.event-row__time {
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
</style>
