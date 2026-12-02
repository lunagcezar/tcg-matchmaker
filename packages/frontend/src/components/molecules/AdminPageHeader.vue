<template>
  <div class="row items-center justify-between q-mb-md q-col-gutter-sm">
    <div class="col-12 col-sm row items-center">
      <q-btn v-if="backTo" flat dense icon="arrow_back" :to="backTo" class="q-mr-sm" />
      <h5 class="q-my-none ellipsis">{{ title }}</h5>
    </div>
    <div class="col-12 col-sm-auto row justify-end">
      <q-btn
        v-if="actionLabel"
        color="primary"
        icon="add"
        :label="actionLabel"
        :to="actionTo"
        @click="actionTo ? undefined : $emit('action')"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ title: string; actionLabel?: string; backTo?: string; actionTo?: string }>();
defineEmits<{ action: [] }>();
</script>
