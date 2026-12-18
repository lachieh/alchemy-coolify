import * as Api from '@distilled.cloud/coolify';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import type { Providers } from './providers.js';
export interface PersistentStorageProps {
    applicationUuid: string;
    /** Logical name without Coolify's automatic application UUID prefix. */
    name: string;
    mountPath: string;
}
export interface PersistentStorage extends Resource<'Coolify.PersistentStorage', PersistentStorageProps, {
    uuid: string;
    name: string;
    mountPath: string;
    revision: string;
}, never, Providers> {
}
/** A persistent named Docker volume. Coolify keeps the mount on stack removal by default. */
export declare const PersistentStorage: import("alchemy/Resource").ResourceClass<PersistentStorage>;
export declare const storageProvider: import("effect/Layer").Layer<Provider.Provider<PersistentStorage>, never, Api.CoolifyOpContext>;
