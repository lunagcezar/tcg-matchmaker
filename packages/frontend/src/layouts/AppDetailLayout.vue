<template>
  <q-page>
    <div v-if="item" class="detail-content" :style="contentStyle">
      <slot />
    </div>
    <div v-else-if="loading" class="text-center q-py-xl">
      <q-spinner size="lg" />
    </div>
    <div v-else-if="showEmpty" class="text-center text-grey q-py-xl">
      <slot name="empty">{{ emptyText || $t('common.noResults') }}</slot>
    </div>
  </q-page>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    item: unknown;
    loading?: boolean;
    width?: string;
    showEmpty?: boolean;
    emptyText?: string;
  }>(),
  {
    loading: false,
    width: '',
    showEmpty: false,
    emptyText: '',
  },
);

const contentStyle = computed(() => ({
  width: '100%',
  maxWidth: props.width || '60rem',
  marginInline: 'auto',
}));
</script>

<style scoped>
.detail-content {
  min-width: 0;
}
</style>
