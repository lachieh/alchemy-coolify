import { Stack, localState } from 'alchemy';
import { passphraseEncryption } from 'alchemy/State/PassphraseEncryption';
import { Config, Effect, Layer } from 'effect';
// In a consuming stack, import from '@lachieh/alchemy-coolify'.
import * as Coolify from '../src/index.js';

export default Stack(
  'Notes',
  {
    providers: Coolify.providers(),
    state: localState().pipe(Layer.provide(passphraseEncryption()), Layer.orDie),
  },
  Effect.gen(function* () {
    const project = yield* Coolify.Project('Project', { name: 'notes' });
    const app = yield* Coolify.Application('App', {
      name: 'notes',
      projectUuid: project.uuid,
      serverUuid: yield* Config.String('COOLIFY_SERVER_UUID'),
      image: yield* Config.String('IMAGE_REPOSITORY'),
      domains: [yield* Config.String('APP_ORIGIN')],
      port: 3000,
      healthCheckPath: '/healthz',
    });
    const volume = yield* Coolify.PersistentStorage('Data', {
      applicationUuid: app.uuid,
      name: 'notes',
      mountPath: '/data',
    });
    const secret = yield* Coolify.EnvironmentVariable('SessionKey', {
      applicationUuid: app.uuid,
      key: 'SESSION_KEY',
      value: yield* Config.Redacted('SESSION_KEY'),
    });
    const release = yield* Coolify.Deployment('Release', {
      applicationUuid: app.uuid,
      image: app.image,
      tag: yield* Config.String('IMAGE_TAG'),
      revision: yield* Config.String('RELEASE_ID'),
      dependencies: [app.revision, volume.revision, secret.revision],
      waitForHealthy: true,
    });
    return { application: app.uuid, deployment: release.uuid };
  }),
);
