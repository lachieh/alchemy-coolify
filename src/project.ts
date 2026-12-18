import * as Api from '@distilled.cloud/coolify';
import { isResolved } from 'alchemy/Diff';
import { Unowned } from 'alchemy/AdoptPolicy';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import { Effect } from 'effect';
import { invalid, marker, missing, read, requireId, unique, write } from './api.js';
import type { Providers } from './providers.js';

export interface ProjectProps {
  name: string;
}

export interface Project extends Resource<
  'Coolify.Project',
  ProjectProps,
  {
    uuid: string;
    name: string;
  },
  never,
  Providers,
  { uuid: string }
> {}

/** A Coolify project, including its default production environment. Retained on removal. */
export const Project = Resource<Project>('Coolify.Project', { defaultRemovalPolicy: 'retain' });

const get = (uuid: string) => missing(read('get project', Api.getProject({ uuid })));
const list = () => read('list projects', Api.listProjects({}));
const attributes = Effect.fn(function* (p: Api.Project) {
  if (!p.name) return yield* invalid('Coolify did not return a project name');
  return { uuid: yield* requireId(p.uuid, 'project'), name: p.name };
});

export const projectProvider = Provider.succeed(Project, {
  stables: ['uuid'],
  nuke: { skip: true },
  list: () => list().pipe(Effect.flatMap((items) => Effect.forEach(items, attributes))),
  lookup: Effect.fn(function* ({ uuid }) {
    const p = yield* get(yield* requireId(uuid, 'project'));
    if (p) return yield* attributes(p);
  }),
  read: Effect.fn(function* ({ olds, output, instanceId }) {
    const p = output
      ? yield* get(output.uuid)
      : yield* unique(
          (yield* list()).filter((p) => p.name === olds.name),
          'project',
        );
    if (!p) return;
    const attrs = yield* attributes(p);
    return output || p.description === marker(instanceId) ? attrs : Unowned(attrs);
  }),
  diff: Effect.fn(function* ({ news, output }) {
    if (output && isResolved(news) && output.name !== news.name) return { action: 'update' };
  }),
  reconcile: Effect.fn(function* ({ news, output, instanceId }) {
    if (!news.name.trim()) return yield* invalid('A project name is required');
    const description = marker(instanceId);
    let uuid = output?.uuid;
    if (!uuid) {
      const existing = yield* unique(
        (yield* list()).filter((p) => p.name === news.name),
        'project',
      );
      if (existing && existing.description !== description)
        return yield* invalid('A different project already uses this name');
      const result =
        existing ??
        (yield* write('create project', Api.createProject({ name: news.name, description })));
      uuid = yield* requireId(result.uuid, 'project');
    } else {
      yield* write(
        'update project',
        Api.updateProjectByUuid({ uuid, name: news.name, description }),
      );
    }
    const saved = yield* get(uuid);
    if (!saved || saved.name !== news.name)
      return yield* invalid('Coolify did not save the requested project');
    return yield* attributes(saved);
  }),
  delete: ({ output }) =>
    missing(write('delete empty project', Api.deleteProject({ uuid: output.uuid }))).pipe(
      Effect.asVoid,
    ),
});
