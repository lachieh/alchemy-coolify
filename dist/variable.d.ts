import * as Api from '@distilled.cloud/coolify';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import { Redacted } from 'effect';
import type { Providers } from './providers.js';
export interface EnvironmentVariableProps {
    applicationUuid: string;
    key: string;
    /** Use encrypted Alchemy state. A redacted value still has to be persisted. */
    value: Redacted.Redacted<string>;
}
export interface EnvironmentVariable extends Resource<'Coolify.EnvironmentVariable', EnvironmentVariableProps, {
    uuid: string;
    key: string;
    revision: string;
    configured: boolean;
}, never, Providers> {
}
/** A literal variable on one application, excluding preview deployments. */
export declare const EnvironmentVariable: import("alchemy/Resource").ResourceClass<EnvironmentVariable>;
export declare const variableProvider: import("effect/Layer").Layer<Provider.Provider<EnvironmentVariable>, never, Api.CoolifyOpContext>;
