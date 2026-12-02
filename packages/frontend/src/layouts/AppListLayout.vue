<template>
  <q-page>
    <div class="row items-center justify-between q-mb-md q-col-gutter-sm">
      <h5 class="q-my-none col-12 col-sm">{{ title }}</h5>
      <div class="col-12 col-sm-auto row items-center q-gutter-sm justify-end">
        <slot name="actions" />
      </div>
    </div>
    <slot name="filters" />
    <div v-if="loading" class="text-center q-py-xl">
      <q-spinner size="lg" />
    </div>
    <template v-else>
      <slot />
      <div v-if="empty" class="text-center text-grey q-py-xl">
        {{ emptyText || $t('common.noResults') }}
      </div>
    </template>
  </q-page>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    title: string;
    loading: boolean;
    empty: boolean;
    emptyText?: string;
  }>(),
  {
    emptyText: '',
  },
);
</script>
