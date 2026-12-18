import * as Api from '@distilled.cloud/coolify';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import type { Providers } from './providers.js';
export interface ProjectProps {
    name: string;
}
export interface Project extends Resource<'Coolify.Project', ProjectProps, {
    uuid: string;
    name: string;
}, never, Providers, {
    uuid: string;
}> {
}
/** A Coolify project, including its default production environment. Retained on removal. */
export declare const Project: import("alchemy/Resource").ResourceClass<Project>;
export declare const projectProvider: import("effect/Layer").Layer<Provider.Provider<Project>, never, Api.CoolifyOpContext>;
