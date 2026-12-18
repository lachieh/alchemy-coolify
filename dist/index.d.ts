import * as Api from '@distilled.cloud/coolify';
import { Layer, Redacted } from 'effect';
import { Providers } from './providers.js';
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
/** Layer for use with Alchemy.Stack. Credentials are resolved on the first API request. */
export declare const providers: (options?: ProvidersOptions) => Layer.Layer<Api.Credentials | Providers, never, import("effect/http/HttpClient").HttpClient>;
