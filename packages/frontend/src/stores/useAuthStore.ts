import type { User } from '@supabase/supabase-js';
import type { Role } from '@tcg/shared';
import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

import { apiGet, apiPost } from '@/composables/useApi';
import { supabase } from '@/lib/supabase';

const REMEMBER_ME_KEY = 'tcg_remember_me';

export type UserProfile = {
  id: string;
  email: string;
  username: string;
  role: Role;
  avatar_path: string | null;
  created_at: string;
};

export type SignupPayload = {
  email: string;
  password: string;
  username: string;
  accepted_privacy: boolean;
  turnstile_token?: string;
};

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null);
  const profile = ref<UserProfile | null>(null);
  const loading = ref(false);
  const onboardingRequired = ref<boolean | null>(null);

  function getRememberMe(): boolean {
    return localStorage.getItem(REMEMBER_ME_KEY) !== 'false';
  }

  async function restoreSession() {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) {
      if (!getRememberMe()) {
        await supabase.auth.signOut();
        user.value = null;
        return;
      }
      user.value = data.session.user;
      const profileResult = await fetchProfile();
      if (!profileResult.data) {
        await supabase.auth.signOut();
        user.value = null;
      }
    }
  }

  async function fetchProfile(): Promise<{ data: UserProfile | null; error: string | null }> {
    if (!supabase || !user.value) {
      profile.value = null;
      return { data: null, error: null };
    }
    try {
      const json = (await apiGet('/api/auth/me')) as {
        data: UserProfile | null;
        error: string | null;
      };
      if (json.error || !json.data) {
        profile.value = null;
        return { data: null, error: json.error ?? 'Profile not found' };
      }
      profile.value = json.data;
      return json;
    } catch (error) {
      profile.value = null;
      return {
        data: null,
        error: error instanceof Error ? error.message : 'Failed to load profile',
      };
    }
  }

  /**
   * Signup is handled by the worker so that the Auth user, the public profile
   * and the consent record are created (or compensated) together.
   */
  async function signUp(payload: SignupPayload) {
    if (!supabase) throw new Error('Supabase not configured');
    loading.value = true;
    try {
      const body = (await apiPost('/api/auth/signup', payload)) as {
        data: { id: string; username: string } | null;
        error: string | null;
      };
      if (body.error || !body.data) throw new Error(body.error ?? 'Failed to sign up');
      return body.data;
    } finally {
      loading.value = false;
    }
  }

  async function signIn(identifier: string, password: string, rememberMe = true) {
    if (!supabase) throw new Error('Supabase not configured');
    loading.value = true;
    try {
      let sessionUser: User | null = null;

      if (identifier.includes('@')) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: identifier,
          password,
        });
        if (error) throw error;
        sessionUser = data.user;
      } else {
        const body = (await apiPost('/api/auth/login', { identifier, password })) as {
          data: { access_token: string; refresh_token: string } | null;
          error: string | null;
        };
        if (body.error || !body.data) throw new Error(body.error ?? 'Invalid credentials');

        const { data, error } = await supabase.auth.setSession({
          access_token: body.data.access_token,
          refresh_token: body.data.refresh_token,
        });
        if (error) throw error;
        sessionUser = data.user;
      }

      localStorage.setItem(REMEMBER_ME_KEY, rememberMe ? 'true' : 'false');
      user.value = sessionUser;

      const profileResult = await fetchProfile();
      if (profileResult.error || !profileResult.data) {
        await supabase.auth.signOut();
        user.value = null;
        profile.value = null;
        throw new Error(profileResult.error ?? 'Profile not found');
      }
      return { user: sessionUser };
    } finally {
      loading.value = false;
    }
  }

  async function handleRejectedSession() {
    await supabase?.auth.signOut();
    user.value = null;
    profile.value = null;
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    user.value = null;
    profile.value = null;
  }

  async function updatePassword(newPassword: string): Promise<{ error?: string }> {
    if (!supabase) return { error: 'Supabase not configured' };
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) return { error: error.message };
      return {};
    } catch {
      return { error: 'Failed to update password' };
    }
  }

  async function checkOnboarding(): Promise<boolean> {
    if (onboardingRequired.value !== null) return onboardingRequired.value;
    try {
      const j = await apiGet('/api/auth/onboarding');
      onboardingRequired.value = !(j.data as Record<string, unknown>)?.hasAdmin;
      return onboardingRequired.value;
    } catch {
      onboardingRequired.value = false;
      return false;
    }
  }

  watch(
    () => user.value?.id,
    () => {
      if (!user.value) profile.value = null;
    },
  );

  return {
    user,
    profile,
    loading,
    onboardingRequired,
    restoreSession,
    fetchProfile,
    signUp,
    signIn,
    handleRejectedSession,
    signOut,
    updatePassword,
    checkOnboarding,
  };
});
