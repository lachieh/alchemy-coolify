import * as Api from '@distilled.cloud/coolify';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import type { Providers } from './providers.js';
export interface DeploymentProps {
    applicationUuid: string;
    /** A release ID, e.g. an image digest or a Git revision. */
    revision: string;
    /** The image repository must match the configured application. Optionally select its release tag. */
    image: string;
    tag?: string;
    /** Use other resources' revision outputs for ordering and redeployment on changes. */
    dependencies?: readonly string[];
    /** Require Coolify to report running:healthy after the deployment finishes. */
    waitForHealthy?: boolean;
    /** Includes deployment and optional health polling. Default 600. */
    timeoutSeconds?: number;
}
export interface Deployment extends Resource<'Coolify.Deployment', DeploymentProps, {
    uuid: string;
    revision: string;
    applicationUuid: string;
}, never, Providers> {
}
/** One explicit release. Removing this resource never rolls back or stops the application. */
export declare const Deployment: import("alchemy/Resource").ResourceClass<Deployment>;
export declare const deploymentProvider: import("effect/Layer").Layer<Provider.Provider<Deployment>, never, Api.CoolifyOpContext>;
