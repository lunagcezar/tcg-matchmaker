import * as Sentry from '@sentry/vue';
import type { Router } from 'vue-router';

import { defineBoot } from '#q-app';
import { envValue } from '@/lib/env';

export default defineBoot(({ app, router }) => {
  const dsn = envValue('SENTRY_DSN');
  if (!dsn) {
    return;
  }

  Sentry.init({
    app,
    dsn,
    integrations: [
      Sentry.browserTracingIntegration({ router: router as Router }),
      Sentry.replayIntegration(),
    ],
    tracesSampleRate: 1.0,
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,
  });
});
