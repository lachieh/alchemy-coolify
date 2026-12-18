import * as Api from '@distilled.cloud/coolify';
import { Unowned } from 'alchemy/AdoptPolicy';
import { isResolved } from 'alchemy/Diff';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import { Effect, Redacted } from 'effect';
import { invalid, missing, read, requireId, unique, write } from './api.js';
import type { Providers } from './providers.js';

export interface EnvironmentVariableProps {
  applicationUuid: string;
  key: string;
  /** Use encrypted Alchemy state. A redacted value still has to be persisted. */
  value: Redacted.Redacted<string>;
}

export interface EnvironmentVariable extends Resource<
  'Coolify.EnvironmentVariable',
  EnvironmentVariableProps,
  {
    uuid: string;
    key: string;
    revision: string;
    configured: boolean;
  },
  never,
  Providers
> {}

/** A literal variable on one application, excluding preview deployments. */
export const EnvironmentVariable = Resource<EnvironmentVariable>('Coolify.EnvironmentVariable', {
  defaultRemovalPolicy: 'retain',
});

const find = Effect.fn('Coolify.findVariable')(function* (props: EnvironmentVariableProps) {
  const uuid = yield* requireId(props.applicationUuid, 'application');
  const rows = yield* read('list environment variables', Api.listEnvsByApplicationUuid({ uuid }));
  return yield* unique(
    rows.filter((row) => row.key === props.key && !row.is_preview),
    'application variable',
  );
});
const attributes = Effect.fn(function* (
  row: Api.EnvironmentVariable,
  props: EnvironmentVariableProps,
  revision: string,
) {
  const uuid = yield* requireId(row.uuid, 'environment variable');
  // Some tokens may see the key and flags without seeing the value.
  const configured =
    row.is_literal === true &&
    (row.value === undefined || Redacted.value(row.value) === Redacted.value(props.value));
  return { uuid, key: props.key, revision, configured };
});

export const variableProvider = Provider.succeed(EnvironmentVariable, {
  nuke: { skip: true },
  stables: ['uuid', 'key'],
  read: Effect.fn(function* ({ olds, output, instanceId }) {
    const row = yield* missing(find(olds));
    if (!row) return;
    const attrs = yield* attributes(row, olds, output?.revision ?? instanceId);
    if (output && row.uuid !== output.uuid)
      return yield* invalid('The environment variable was replaced outside the stack');
    return output ? attrs : Unowned(attrs);
  }),
  diff: Effect.fn(function* ({ olds, news, output }) {
    if (!isResolved(news)) return;
    if (olds && (olds.applicationUuid !== news.applicationUuid || olds.key !== news.key))
      return { action: 'replace' };
    if (output && (!output.configured || Redacted.value(olds.value) !== Redacted.value(news.value)))
      return { action: 'update' };
  }),
  reconcile: Effect.fn(function* ({ news, output }) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(news.key) || !Redacted.isRedacted(news.value))
      return yield* invalid('Expected a variable name and a Redacted value');
    const existing = yield* find(news);
    if (existing && (!output || existing.uuid !== output.uuid))
      return yield* invalid('A different environment variable uses this key');
    const value = Redacted.value(news.value);
    const input = {
      uuid: news.applicationUuid,
      key: news.key,
      value,
      is_literal: true,
      is_multiline: value.includes('\n'),
      is_preview: false,
    };
    if (existing) yield* write('update variable', Api.updateEnvByApplicationUuid(input));
    else yield* write('create variable', Api.createEnvByApplicationUuid(input));
    const saved = yield* find(news);
    if (!saved) return yield* invalid('Missing environment variable after write');
    const attrs = yield* attributes(saved, news, crypto.randomUUID());
    if (!attrs.configured)
      return yield* invalid('Coolify did not persist the requested variable as a literal');
    return attrs;
  }),
  delete: ({ olds, output }) =>
    missing(
      write(
        'delete variable',
        Api.deleteEnvByApplicationUuid({ uuid: olds.applicationUuid, env_uuid: output.uuid }),
      ),
    ).pipe(Effect.asVoid),
});
