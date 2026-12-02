<template>
  <AppCard
    :title="$t('store.create')"
    width="600px"
    page-class="q-pa-md flex flex-center"
    body-class=""
    title-class="q-my-none"
    :error="error"
  >
    <q-form ref="formRef" class="q-gutter-md" @submit.prevent="save">
      <q-input
        v-model="form.name"
        :label="$t('store.name')"
        outlined
        :rules="[(v: string) => !!v || $t('auth.required')]"
      />
      <LocationAutocomplete
        ref="locationRef"
        v-model="form.address"
        :label="$t('store.address')"
        :rules="[(v: string) => !!v || $t('auth.required')]"
        @select="onLocationSelect"
      />
      <div class="row q-col-gutter-sm">
        <q-input
          v-model="form.city"
          class="col-12 col-sm-6"
          :label="$t('store.city')"
          outlined
          :rules="[(v: string) => !!v || $t('auth.required')]"
        />
        <q-input
          v-model="form.state"
          class="col-12 col-sm-6"
          :label="$t('store.state')"
          outlined
          :rules="[(v: string) => !!v || $t('auth.required')]"
        />
      </div>
      <q-input v-model="form.phone" :label="$t('store.phone')" outlined />
      <q-btn
        type="submit"
        color="primary"
        :label="$t('common.save')"
        class="full-width"
        :loading="saving"
      />
    </q-form>
  </AppCard>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import LocationAutocomplete from '@/components/molecules/fields/LocationAutocomplete.vue';
import { useFormSubmit } from '@/composables/useFormSubmit';
import AppCard from '@/layouts/AppCardLayout.vue';
import { useStoreStore } from '@/stores/useStoreStore';

const storeStore = useStoreStore();
const router = useRouter();
const formRef = ref<{ validate: () => Promise<boolean> } | null>(null);
const locationRef = ref<InstanceType<typeof LocationAutocomplete>>();
const form = reactive({
  name: '',
  address: '',
  city: 'Fortaleza',
  state: 'Ceará',
  lat: 0,
  lng: 0,
  phone: '',
});

function onLocationSelect(
  lat: number,
  lng: number,
  _displayName: string,
  city?: string,
  state?: string,
) {
  form.lat = lat;
  form.lng = lng;
  if (city) form.city = city;
  if (state) form.state = state;
  if (!form.address) form.address = _displayName;
}

const { saving, error, save } = useFormSubmit({
  validate: () => formRef.value?.validate() ?? true,
  submit: async () => {
    await storeStore.create({ ...form, lat: Number(form.lat), lng: Number(form.lng) });
  },
  onSuccess: () => void router.push('/stores'),
});
</script>
