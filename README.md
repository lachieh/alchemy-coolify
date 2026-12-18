# Alchemy Coolify

Manage Docker Image applications on Coolify with Alchemy v2 and Effect 4. Configure the application and its data first. Add a `Deployment` when you're ready to roll out a release.

This is an independent MIT-licensed provider for the Coolify v4 REST API. It uses the [Distilled Coolify SDK](https://github.com/alchemy-run/distilled) and targets Alchemy `2.0.0-beta.88` and Effect `~4.2.0`. Use Node.js 24 or later.

## Install from GitHub

```sh
npm install alchemy@2.0.0-beta.88 effect@~4.2.0 github:lachieh/alchemy-coolify
```

For reproducible builds, append `#` and the full Git commit SHA to the GitHub dependency. The compiled ESM and declarations are checked in so installation works with dependency scripts disabled. CI rebuilds and checks them on every push to main.

## Configure a stack

[The example stack](examples/alchemy.run.ts) creates a project, attaches a persistent volume, sets a secret and waits for a healthy release. In your own stack use the package import below.

```ts
import * as Coolify from '@lachieh/alchemy-coolify';
import { Stack, localState } from 'alchemy';
import { Effect } from 'effect';

export default Stack(
  'Notes',
  { providers: Coolify.providers(), state: localState() },
  Effect.gen(function* () {
    const project = yield* Coolify.Project('Project', { name: 'notes' });
    const app = yield* Coolify.Application('App', {
      projectUuid: project.uuid,
      serverUuid: 'replace-with-server-uuid',
      name: 'notes',
      image: 'registry.example.org/team/notes',
      port: 3000,
      domains: ['https://notes.example.org'],
      healthCheckPath: '/healthz',
    });
    const data = yield* Coolify.PersistentStorage('Data', {
      applicationUuid: app.uuid,
      name: 'notes-data',
      mountPath: '/data',
    });
    const release = yield* Coolify.Deployment('Release', {
      applicationUuid: app.uuid,
      image: app.image,
      tag: 'v1.2.3',
      revision: 'v1.2.3',
      dependencies: [app.revision, data.revision],
      waitForHealthy: true,
    });
    return { deployment: release.uuid };
  }),
);
```

Set `COOLIFY_API_BASE_URL` to the full HTTPS API URL, such as `https://coolify.example.org/api/v1`. Supply `COOLIFY_TOKEN` from a secret manager. A layer can also take `{ apiBaseUrl, token: Redacted.make(token) }`. Only loopback addresses may use HTTP. Credentials are resolved lazily.

The token needs read and write access for provisioning, plus deploy access for releases. Creating a project or placing an application on the Coolify host can require a team administrator. Use a token scoped to an existing application or environment when running a separate release stack. Configure registry access on the destination server.

Save the stack as `alchemy.run.ts`, replace the example values, then review the plan before applying it.

```sh
npx alchemy plan --stage production
npx alchemy deploy --stage production
```

## Ownership and data

| Resource              | Behavior                                                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Project`             | Creates a project with Coolify's default environment. Use `Project.lookup({ uuid })` for an existing project.                                                                                                     |
| `Application`         | Manages a Docker Image app. Sets `instant_deploy` to false and disables Git auto-deployment and preview deployments. Checks the configured image, routes, health settings and certificate resolver after writing. |
| `PersistentStorage`   | Attaches one named volume. Pass the short name. Coolify prefixes it with the application UUID. A mount path change keeps the same volume. Renaming requires an explicit migration.                                |
| `EnvironmentVariable` | Manages one literal, non-preview variable. Accepts `Redacted<string>`. Outputs contain metadata only.                                                                                                             |
| `Deployment`          | Optionally sets a tag, checks the image repository, submits one rollout and polls it. The default deadline is ten minutes. Removing the declaration leaves the running release alone.                             |

- Pass an existing environment's name as `environmentName` or use the default `production`. When a server has multiple destinations, supply `destinationUuid`. Supply `certificateResolver: 'none'` when the proxy already has its own certificate. Omitted domains and certificate resolver stay unmanaged.
- Project and application descriptions carry an Alchemy instance marker. Review any existing project, application, variable or mount before opting into adoption. A declaration only owns its own environment key. Avoid using two stacks to manage the same field.
- The four configuration resources default to Alchemy's **retain** policy. Removing them forgets their state and leaves them on Coolify. Use `RemovalPolicy.protect()` to block accidental replacement. Explicit `RemovalPolicy.destroy()` can detach a mount or remove an app. The application delete request disables volume, backup and network deletion. Keep independent backups.
- Redaction hides values in output. **Enable encrypted state before adding variables.** The example uses `passphraseEncryption()` with `ALCHEMY_STATE_PASSPHRASE`. Back up the passphrase and state separately. A token without sensitive read access can verify the key and flags but cannot detect a value changed outside the stack.
- For a separate release stack, use the application UUID and expected image repository directly in `Deployment`. Leave `Application.tag` unset when releases manage the tag. Use immutable tags and pass the source digest as the revision. The revision is a trigger, not an image verification result. Verify the running build in your application's health endpoint.
- Alchemy orders dependencies using resource outputs. Include each resource's `revision` in `dependencies` to trigger a release when its configuration changes. Failed, timed-out or interrupted requests may have started a deployment. Check Coolify before retrying. API reads have bounded transient retries. Writes are never automatically retried by this provider.

## Develop

```sh
npm ci --ignore-scripts
npm run check
```

The tests run Alchemy scratch stacks against a simulated HTTP API. They need no credentials and perform no live deployments. The example is type-checked. The separate `repository.ts` stack manages this GitHub repository and is only for its maintainer.

[MIT license](LICENSE)
