<template>
  <AppCard
    :title="$t('auth.signUp')"
    :error="error"
    :success="success"
    page-class="row items-center justify-center"
  >
    <AuthForm
      :submit-label="$t('auth.signUp')"
      :on-submit="handleSignup"
      :fields="['email', 'username', 'password', 'confirmPassword']"
      :loading="loading"
    >
      <template #extra>
        <TurnstileWidget v-if="siteKey" :site-key="siteKey" @token="turnstileToken = $event" />
        <q-checkbox v-model="acceptedPrivacy" :label="$t('auth.acceptPrivacy')" />
      </template>
      <template #footer>
        <AuthFooter mode="signup" />
      </template>
    </AuthForm>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import AuthFooter from '@/components/molecules/AuthFooter.vue';
import AuthForm from '@/components/molecules/AuthForm.vue';
import TurnstileWidget from '@/components/molecules/TurnstileWidget.vue';
import { usePageMeta } from '@/composables/usePageMeta';
import AppCard from '@/layouts/AppCardLayout.vue';
import { envValue } from '@/lib/env';
import { useAuthStore } from '@/stores/useAuthStore';

usePageMeta({ titleKey: 'meta.signup', descKey: 'meta.signupDesc' });

const authStore = useAuthStore();
const router = useRouter();
const { t } = useI18n();
const loading = ref(false);
const error = ref('');
const success = ref('');
const turnstileToken = ref('');
const acceptedPrivacy = ref(false);

const siteKey = envValue('TURNSTILE_SITE_KEY');

async function handleSignup(data: Record<string, unknown>) {
  const email = String(data.email ?? '');
  const password = String(data.password ?? '');
  const username = String(data.username ?? '');

  loading.value = true;
  error.value = '';
  success.value = '';

  try {
    if (!acceptedPrivacy.value) {
      error.value = t('auth.acceptPrivacy');
      return;
    }
    if (siteKey && !turnstileToken.value) {
      error.value = t('auth.captchaFailed');
      return;
    }

    await authStore.signUp({
      email,
      password,
      username,
      accepted_privacy: acceptedPrivacy.value,
      ...(turnstileToken.value ? { turnstile_token: turnstileToken.value } : {}),
    });

    success.value = t('auth.accountCreated');
    void router.push('/login');
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('auth.signupFailed');
  } finally {
    loading.value = false;
  }
}
</script>
