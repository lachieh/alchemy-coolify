import * as Api from '@distilled.cloud/coolify';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import { Effect } from 'effect';
import type { Providers } from './providers.js';
export interface ApplicationProps {
    projectUuid: string;
    serverUuid: string;
    environmentName?: string;
    destinationUuid?: string;
    name: string;
    /** Registry and repository without a tag. */
    image: string;
    /** Leave unset if a separate Deployment owns the tag. */
    tag?: string;
    port: number;
    /** Comma-free Coolify origins. Omit to leave existing routes untouched. */
    domains?: readonly string[];
    /** Use "none" for a certificate already installed on the proxy. */
    certificateResolver?: string | null;
    /** An HTTP path checked on the exposed port. */
    healthCheckPath?: string;
}
export interface Application extends Resource<'Coolify.Application', ApplicationProps, {
    uuid: string;
    name: string;
    image: string;
    /** Changes on reconciliation. Use in Deployment.dependencies. */
    revision: string;
    configured: boolean;
}, never, Providers, {
    uuid: string;
}> {
}
/** Configures a pre-built Docker image without starting a deployment. */
export declare const Application: import("alchemy/Resource").ResourceClass<Application>;
export declare const getApp: (uuid: string) => Effect.Effect<Api.Application | undefined, import("./api.js").CoolifyError, Api.CoolifyOpContext>;
export declare const applicationProvider: import("effect/Layer").Layer<Provider.Provider<Application>, never, Api.CoolifyOpContext>;
