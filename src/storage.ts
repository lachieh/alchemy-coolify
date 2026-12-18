import * as Api from '@distilled.cloud/coolify';
import { Unowned } from 'alchemy/AdoptPolicy';
import { isResolved } from 'alchemy/Diff';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import { Effect, Schema } from 'effect';
import { invalid, missing, read, requireId, unique, write } from './api.js';
import type { Providers } from './providers.js';

export interface PersistentStorageProps {
  applicationUuid: string;
  /** Logical name without Coolify's automatic application UUID prefix. */
  name: string;
  mountPath: string;
}

export interface PersistentStorage extends Resource<
  'Coolify.PersistentStorage',
  PersistentStorageProps,
  {
    uuid: string;
    name: string;
    mountPath: string;
    revision: string;
  },
  never,
  Providers
> {}

/** A persistent named Docker volume. Coolify keeps the mount on stack removal by default. */
export const PersistentStorage = Resource<PersistentStorage>('Coolify.PersistentStorage', {
  defaultRemovalPolicy: 'retain',
});

const Volume = Schema.Struct({
  id: Schema.optional(Schema.Int),
  uuid: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  mount_path: Schema.NonEmptyString,
  host_path: Schema.optional(Schema.NullOr(Schema.String)),
});
const decode = Schema.decodeUnknownEffect(Schema.Array(Volume));
const physical = (p: PersistentStorageProps) => `${p.applicationUuid}-${p.name}`;

const volumes = Effect.fn('Coolify.listVolumes')(function* (uuid: string) {
  yield* requireId(uuid, 'application');
  const result = yield* read('list storage', Api.listStoragesByApplicationUuid({ uuid }));
  return yield* decode(result.persistent_storages).pipe(
    Effect.mapError(() => invalid('Malformed persistent storage list')),
  );
});
const attributes = (volume: typeof Volume.Type, revision: string) => ({
  uuid: volume.uuid,
  name: volume.name,
  mountPath: volume.mount_path,
  revision,
});

export const storageProvider = Provider.succeed(PersistentStorage, {
  nuke: { skip: true },
  stables: ['uuid'],
  read: Effect.fn(function* ({ olds, output, instanceId }) {
    const rows = yield* missing(volumes(olds.applicationUuid));
    if (!rows) return;
    const volume = yield* unique(
      rows.filter((row) => (output ? row.uuid === output.uuid : row.name === physical(olds))),
      'volume',
    );
    if (!volume) return;
    if (volume.host_path)
      return yield* invalid('Refusing to manage a bind mount as a named volume');
    const attrs = attributes(volume, output?.revision ?? instanceId);
    return output ? attrs : Unowned(attrs);
  }),
  diff: Effect.fn(function* ({ olds, news, output }) {
    if (!isResolved(news)) return;
    if (olds && olds.applicationUuid !== news.applicationUuid) return { action: 'replace' };
    if (output && output.name !== physical(news))
      return yield* invalid(
        'Refusing to rename a volume. Use a new resource and migrate the data first.',
      );
    if (output && output.mountPath !== news.mountPath) return { action: 'update' };
  }),
  reconcile: Effect.fn(function* ({ news, output }) {
    const { applicationUuid: uuid, name, mountPath } = news;
    if (
      !/^[a-z0-9][a-z0-9_.-]*$/i.test(name) ||
      !/^\/(?!\/)[^:\0\n]+$/.test(mountPath) ||
      mountPath.split('/').some((part) => part === '..' || part === '.')
    )
      return yield* invalid('Use a Docker volume name and an absolute non-root mount path');
    const rows = yield* volumes(uuid);
    const current = rows.find((row) => row.uuid === output?.uuid);
    if (output && (!current || current.name !== physical(news) || current.host_path))
      return yield* invalid('The managed volume has changed identity');
    if (
      rows.some(
        (row) =>
          row.uuid !== current?.uuid &&
          (row.name === physical(news) || row.mount_path === mountPath),
      )
    )
      return yield* invalid('Volume name or mount path is already in use');
    if (!current) {
      yield* write(
        'create volume',
        Api.createStorageByApplicationUuid({
          uuid,
          type: 'persistent',
          name,
          mount_path: mountPath,
        }),
      );
    } else if (current.mount_path !== mountPath) {
      // The generated SDK uses uuid for the URL. Coolify accepts id for the body.
      if (!current.id) return yield* invalid('Cannot update a mount without a storage ID');
      yield* write(
        'update mount',
        Api.updateStorageByApplicationUuid({
          uuid,
          id: current.id,
          type: 'persistent',
          mount_path: mountPath,
        }),
      );
    }
    const saved = yield* unique(
      (yield* volumes(uuid)).filter((row) => row.name === physical(news)),
      'volume',
    );
    if (
      !saved ||
      saved.mount_path !== mountPath ||
      saved.host_path ||
      (current && saved.uuid !== current.uuid)
    )
      return yield* invalid('Coolify did not persist the requested mount');
    return attributes(saved, crypto.randomUUID());
  }),
  delete: ({ olds, output }) =>
    missing(
      write(
        'detach volume',
        Api.deleteStorageByApplicationUuid({
          uuid: olds.applicationUuid,
          storage_uuid: output.uuid,
        }),
      ),
    ).pipe(Effect.asVoid),
});
