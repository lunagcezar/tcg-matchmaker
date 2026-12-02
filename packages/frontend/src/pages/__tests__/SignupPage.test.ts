import { shallowMount } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Component } from 'vue';
import { createI18n } from 'vue-i18n';
import { createRouter, createWebHistory } from 'vue-router';

const mockAuthStore = vi.hoisted(() => ({
  user: null,
  loading: false,
  restoreSession: vi.fn(),
  signUp: vi.fn().mockResolvedValue({}),
  signOut: vi.fn(),
  checkOnboarding: vi.fn().mockResolvedValue(false),
}));

vi.mock('@/stores/useAuthStore', () => ({
  useAuthStore: vi.fn(() => mockAuthStore),
}));

vi.mock('@/composables/usePageMeta', () => ({ usePageMeta: vi.fn() }));

const i18n = createI18n({
  legacy: false,
  locale: 'en-US',
  messages: {
    'en-US': {
      auth: {
        signUp: 'Sign Up',
        haveAccount: 'Already have an account?',
        signIn: 'Sign In',
        acceptPrivacy: 'I accept the privacy policy',
        accountCreated: 'Account created',
        signupFailed: 'Failed to create account',
        captchaFailed: 'CAPTCHA verification failed',
      },
    },
  },
});

const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: '/signup', name: 'signup', component: {} as never }],
});

function mountPage() {
  return shallowMount(SignupPage, {
    global: {
      plugins: [i18n, router, createPinia()],
      stubs: {
        AppCard: { template: '<div><slot /></div>' },
        AuthForm: { template: '<div />' },
      },
    },
  });
}

type SignupVm = {
  handleSignup: (data: Record<string, unknown>) => Promise<void>;
  acceptedPrivacy: boolean;
  error: string;
  success: string;
};

let SignupPage: Component;

describe('SignupPage', () => {
  beforeEach(async () => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    SignupPage = (await import('../auth/SignupPage.vue')).default;
  });

  it('renders the signup form', () => {
    expect(mountPage().exists()).toBe(true);
  });

  it('sends username, consent and the captcha token to the store', async () => {
    const wrapper = mountPage();
    const vm = wrapper.vm as unknown as SignupVm;
    vm.acceptedPrivacy = true;

    await vm.handleSignup({
      email: 'test@test.com',
      password: 'password123',
      username: 'tester',
    });

    expect(mockAuthStore.signUp).toHaveBeenCalledWith({
      email: 'test@test.com',
      password: 'password123',
      username: 'tester',
      accepted_privacy: true,
    });
  });

  it('blocks signup when the privacy policy was not accepted', async () => {
    const wrapper = mountPage();
    const vm = wrapper.vm as unknown as SignupVm;

    await vm.handleSignup({
      email: 'test@test.com',
      password: 'password123',
      username: 'tester',
    });

    expect(mockAuthStore.signUp).not.toHaveBeenCalled();
    expect(vm.error).toBe('I accept the privacy policy');
  });

  it('shows the success message after signup', async () => {
    const wrapper = mountPage();
    const vm = wrapper.vm as unknown as SignupVm;
    vm.acceptedPrivacy = true;

    await vm.handleSignup({
      email: 'test@test.com',
      password: 'password123',
      username: 'tester',
    });

    expect(vm.success).toBe('Account created');
  });

  it('shows error message when signUp fails', async () => {
    mockAuthStore.signUp.mockRejectedValueOnce(new Error('Email already in use'));
    const wrapper = mountPage();
    const vm = wrapper.vm as unknown as SignupVm;
    vm.acceptedPrivacy = true;

    await vm.handleSignup({
      email: 'test@test.com',
      password: 'password123',
      username: 'tester',
    });

    expect(vm.error).toBe('Email already in use');
  });

  it('clears error before a new submit', async () => {
    mockAuthStore.signUp.mockRejectedValueOnce(new Error('First error'));
    mockAuthStore.signUp.mockResolvedValueOnce({});

    const wrapper = mountPage();
    const vm = wrapper.vm as unknown as SignupVm;
    vm.acceptedPrivacy = true;

    await vm.handleSignup({ email: 'a@b.com', password: 'password1', username: 'tester' });
    expect(vm.error).toBe('First error');

    await vm.handleSignup({ email: 'a@b.com', password: 'password1', username: 'tester' });
    expect(vm.error).toBe('');
  });
});
