import * as Api from '@distilled.cloud/coolify';
import * as Provider from 'alchemy/Provider';
import { Config, Effect, Layer, Redacted } from 'effect';
import { Application, applicationProvider } from './application.js';
import { Deployment, deploymentProvider } from './deployment.js';
import { Project, projectProvider } from './project.js';
import { Providers } from './providers.js';
import { PersistentStorage, storageProvider } from './storage.js';
import { EnvironmentVariable, variableProvider } from './variable.js';

export { CoolifyError } from './api.js';
export { Application, type ApplicationProps } from './application.js';
export { Deployment, type DeploymentProps } from './deployment.js';
export { Project, type ProjectProps } from './project.js';
export { Providers } from './providers.js';
export { PersistentStorage, type PersistentStorageProps } from './storage.js';
export { EnvironmentVariable, type EnvironmentVariableProps } from './variable.js';

export interface ProvidersOptions {
  /** Full API base including /api/v1. Defaults to COOLIFY_API_BASE_URL. */
  apiBaseUrl?: string;
  /** Defaults to COOLIFY_TOKEN. */
  token?: Redacted.Redacted<string>;
}

const credentials = (options: ProvidersOptions) =>
  Layer.effect(
    Api.Credentials,
    Effect.cached(
      Effect.gen(function* () {
        const apiKey = options.token ?? (yield* Config.Redacted('COOLIFY_TOKEN'));
        const raw = options.apiBaseUrl ?? (yield* Config.String('COOLIFY_API_BASE_URL'));
        const url = URL.parse(raw);
        if (
          !url ||
          url.username ||
          url.password ||
          url.hash ||
          url.search ||
          (url.protocol !== 'https:' &&
            !(
              url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
            )) ||
          !url.pathname.replace(/\/+$/, '').endsWith('/api/v1')
        ) {
          return yield* Effect.die(
            new Error(
              'Use a secure Coolify URL ending in /api/v1 (loopback HTTP is also accepted)',
            ),
          );
        }
        if (!Redacted.value(apiKey).trim())
          return yield* Effect.die(new Error('Missing Coolify token'));
        return { apiBaseUrl: url.href.replace(/\/+$/, ''), apiKey };
      }).pipe(Effect.orDie),
    ),
  );

/** Layer for use with Alchemy.Stack. Credentials are resolved on the first API request. */
export const providers = (options: ProvidersOptions = {}) =>
  Layer.effect(
    Providers,
    Provider.collection([Project, Application, PersistentStorage, EnvironmentVariable, Deployment]),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        projectProvider,
        applicationProvider,
        storageProvider,
        variableProvider,
        deploymentProvider,
      ),
    ),
    Layer.provideMerge(credentials(options)),
  );
