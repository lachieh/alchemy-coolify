import * as Test from '@alchemy.run/test/Vitest';
import { RemovalPolicy } from 'alchemy';
import { Effect, Exit, Redacted } from 'effect';
import { beforeEach, afterEach, expect, vi } from 'vitest';
import * as Coolify from '../src/index.js';
import { Instance } from './fixture.js';

const { test } = Test.make({
  providers: Coolify.providers({
    token: Redacted.make('test-token'),
    apiBaseUrl: 'https://coolify.example.com/api/v1/',
  }),
});
let instance: Instance;
beforeEach(() => {
  instance = new Instance();
  vi.stubGlobal('fetch', instance.fetch);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const image = 'example.org/team/notes';
function declare({
  tag = 'v1',
  value = 'initial-value',
  mountPath = '/data',
  deploy = true,
  timeoutSeconds = 10,
} = {}) {
  return Effect.gen(function* () {
    const project = yield* Coolify.Project('Project', { name: 'notes' });
    const app = yield* Coolify.Application('App', {
      projectUuid: project.uuid,
      name: 'notes',
      serverUuid: 'server',
      image,
      domains: ['https://example.org'],
      port: 3000,
      healthCheckPath: '/healthz',
      certificateResolver: 'none',
    });
    const volume = yield* Coolify.PersistentStorage('Data', {
      applicationUuid: app.uuid,
      name: 'data',
      mountPath,
    });
    const secret = yield* Coolify.EnvironmentVariable('Secret', {
      applicationUuid: app.uuid,
      key: 'SESSION_KEY',
      value: Redacted.make(value),
    });
    const release = deploy
      ? yield* Coolify.Deployment('Release', {
          applicationUuid: app.uuid,
          image: app.image,
          tag,
          revision: tag,
          dependencies: [app.revision, volume.revision, secret.revision],
          waitForHealthy: true,
          timeoutSeconds,
        })
      : undefined;
    return { uuid: app.uuid, volumeName: volume.name, secret, release: release?.uuid };
  });
}

test.provider(
  'configures storage and literals before a controlled rollout, then converges',
  (stack) =>
    Effect.gen(function* () {
      const first = yield* stack.deploy(declare());
      expect(first).toMatchObject({ uuid: 'app', volumeName: 'app-data', release: 'rollout' });
      expect(JSON.stringify(first)).not.toContain('initial-value');
      expect(instance.createdWithInstantDeploy).toBe(false);
      expect(instance.deploymentSnapshot).toEqual({ volume: true, variable: true, tag: 'v1' });
      expect(instance.variable?.is_literal).toBe(true);
      const writes = instance.writes.slice();
      yield* stack.deploy(declare());
      expect(instance.writes).toEqual(writes);
      yield* stack.deploy(declare({ value: '$updated' }));
      expect(instance.deployments).toBe(2);
      yield* stack.deploy(declare({ tag: 'v2', value: '$updated', mountPath: '/store' }));
      expect(instance.volume).toMatchObject({
        uuid: 'vol',
        name: 'app-data',
        mount_path: '/store',
      });
      expect(instance.variable).toMatchObject({ uuid: 'key', value: '$updated' });
      expect(instance.deployments).toBe(3);
      expect(instance.deploymentSnapshot?.tag).toBe('v2');
      yield* stack.destroy();
      expect(instance.writes.some((w) => w.startsWith('DELETE'))).toBe(false);
    }),
);

test.provider('configuration alone never starts an application', (stack) =>
  Effect.gen(function* () {
    yield* stack.deploy(declare({ deploy: false }));
    expect(instance.deployments).toBe(0);
    expect(instance.app?.instant_deploy).toBe(false);
    yield* stack.destroy();
  }),
);

test.provider('a namesake is not silently adopted', (stack) =>
  Effect.gen(function* () {
    instance.project = { uuid: 'prj', name: 'notes', description: 'Owned elsewhere' };
    const result = yield* Effect.exit(stack.deploy(Coolify.Project('Project', { name: 'notes' })));
    expect(Exit.isFailure(result)).toBe(true);
    expect(instance.writes).toEqual([]);
  }),
);

test.provider('the requested resolver must survive a read-back', (stack) =>
  Effect.gen(function* () {
    instance.ignoreResolver = true;
    expect(Exit.isFailure(yield* Effect.exit(stack.deploy(declare())))).toBe(true);
    expect(instance.requests).toContain('GET /applications/app');
    expect(instance.deployments).toBe(0);
  }),
);

test.provider('a failed start is never retried and error payloads stay private', (stack) =>
  Effect.gen(function* () {
    instance.rejectStart = true;
    const result = yield* Effect.exit(stack.deploy(declare()));
    expect(Exit.isFailure(result)).toBe(true);
    expect(instance.deployments).toBe(1);
    expect(String(result)).not.toContain('do-not-log-response-body');
  }),
);

test.provider('a failed queue entry fails the release and omits deployment logs', (stack) =>
  Effect.gen(function* () {
    instance.status = 'failed';
    const result = yield* Effect.exit(stack.deploy(declare()));
    expect(Exit.isFailure(result)).toBe(true);
    expect(instance.requests).toContain('GET /deployments/rollout');
    expect(String(result)).not.toContain('do-not-log-response-body');
  }),
);

test.provider('a pending deployment is bounded and is never resubmitted during polling', (stack) =>
  Effect.gen(function* () {
    instance.status = 'queued';
    const result = yield* Effect.exit(stack.deploy(declare({ timeoutSeconds: 0.25 })));
    expect(Exit.isFailure(result)).toBe(true);
    expect(instance.deployments).toBe(1);
    expect(instance.requests).toContain('GET /deployments/rollout');
  }),
);

test.provider('explicitly opting into removal detaches exactly the managed mount', (stack) =>
  Effect.gen(function* () {
    yield* stack.deploy(
      Coolify.PersistentStorage('Data', {
        applicationUuid: 'app',
        name: 'data',
        mountPath: '/data',
      }).pipe(RemovalPolicy.destroy()),
    );
    yield* stack.destroy();
    expect(instance.volume).toBeUndefined();
    expect(instance.writes).toEqual([
      'POST /applications/app/storages',
      'DELETE /applications/app/storages/vol',
    ]);
  }),
);

test.provider('renaming a volume cannot silently swap the underlying data', (stack) =>
  Effect.gen(function* () {
    const mount = (name: string) =>
      Coolify.PersistentStorage('Data', { applicationUuid: 'app', name, mountPath: '/data' });
    yield* stack.deploy(mount('original'));
    const result = yield* Effect.exit(stack.deploy(mount('empty')));
    expect(Exit.isFailure(result)).toBe(true);
    expect(instance.volume?.name).toBe('app-original');
    expect(instance.writes).toEqual(['POST /applications/app/storages']);
  }),
);

test.provider('an unrelated mount on the requested path blocks creation', (stack) =>
  Effect.gen(function* () {
    instance.volume = { id: 5, name: 'somebody-else', mount_path: '/data', uuid: 'other' };
    const result = yield* Effect.exit(
      stack.deploy(
        Coolify.PersistentStorage('Data', {
          applicationUuid: 'app',
          name: 'original',
          mountPath: '/data',
        }),
      ),
    );
    expect(Exit.isFailure(result)).toBe(true);
    expect(instance.writes).toEqual([]);
  }),
);

test.provider('a deployment refuses to change the image tag on the wrong repository', (stack) =>
  Effect.gen(function* () {
    instance.app = {
      uuid: 'app',
      build_pack: 'dockerimage',
      docker_registry_image_name: 'example.org/another/app',
    };
    const result = yield* Effect.exit(
      stack.deploy(
        Coolify.Deployment('Release', {
          applicationUuid: 'app',
          image,
          tag: 'new',
          revision: 'new',
        }),
      ),
    );
    expect(Exit.isFailure(result)).toBe(true);
    expect(instance.writes).toEqual([]);
  }),
);
