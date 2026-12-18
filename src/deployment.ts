import * as Api from '@distilled.cloud/coolify';
import { isResolved } from 'alchemy/Diff';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import { Effect, Schedule } from 'effect';
import { CoolifyError, invalid, read, requireId, write } from './api.js';
import { getApp } from './application.js';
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

export interface Deployment extends Resource<
  'Coolify.Deployment',
  DeploymentProps,
  {
    uuid: string;
    revision: string;
    applicationUuid: string;
  },
  never,
  Providers
> {}

/** One explicit release. Removing this resource never rolls back or stops the application. */
export const Deployment = Resource<Deployment>('Coolify.Deployment');

const poll = Schedule.spaced('3 seconds');

const checkTarget = Effect.fn('Coolify.checkTarget')(function* (p: DeploymentProps) {
  const app = yield* getApp(p.applicationUuid);
  if (!app || app.docker_registry_image_name !== p.image)
    return yield* invalid('The target image repository does not match the application');
  if (p.waitForHealthy && !app.health_check_enabled)
    return yield* invalid('Enable an application health check before waiting for health');
  return app;
});

const release = Effect.fn('Coolify.release')(function* (p: DeploymentProps) {
  const { applicationUuid, tag, revision } = p;
  if (!revision.trim() || (tag !== undefined && !/^[\w][\w.-]{0,127}$/.test(tag)))
    return yield* invalid('Expected a revision and a valid Docker image tag');
  const app = yield* checkTarget(p);
  if (tag && tag !== app.docker_registry_image_tag) {
    yield* write(
      'set image tag',
      Api.updateApplicationByUuid({
        uuid: applicationUuid,
        docker_registry_image_tag: tag,
        instant_deploy: false,
      }),
    );
    if ((yield* checkTarget(p)).docker_registry_image_tag !== tag)
      return yield* invalid('The requested image tag was not saved');
  }

  const response = yield* write(
    'start deployment',
    Api.deployByTagOrUuid({ uuid: applicationUuid }),
  );
  const [result, ...others] = response.deployments ?? [];
  if (!result || result.resource_uuid !== applicationUuid || others.length)
    return yield* invalid('Coolify did not queue exactly one deployment for the target');
  const uuid = yield* requireId(result.deployment_uuid, 'deployment');

  const check = Effect.gen(function* () {
    const row = yield* read('check deployment', Api.getDeployment({ uuid }));
    if (row.deployment_uuid !== uuid) return yield* invalid('Unexpected deployment ID');
    if (row.status === 'finished') return true;
    if (row.status === 'queued' || row.status === 'in_progress' || row.status === 'pending')
      return false;
    return yield* new CoolifyError({
      reason: 'DeploymentFailed',
      message: `Coolify deployment ${uuid} did not finish successfully. Inspect its logs in Coolify.`,
    });
  });
  yield* check.pipe(Effect.repeat({ schedule: poll, until: (ready) => ready }));

  if (p.waitForHealthy) {
    yield* checkTarget(p).pipe(
      Effect.flatMap((current) => {
        if (tag && current.docker_registry_image_tag !== tag)
          return Effect.fail(invalid('The image tag changed during deployment'));
        return Effect.succeed(current.status === 'running:healthy');
      }),
      Effect.repeat({ schedule: poll, until: (ready) => ready }),
    );
  }
  return { uuid, revision, applicationUuid };
});

export const deploymentProvider = Provider.succeed(Deployment, {
  nuke: { skip: true },
  diff: Effect.fn(function* ({ olds, news }) {
    if (olds && isResolved(news) && olds.applicationUuid !== news.applicationUuid)
      return { action: 'replace' };
  }),
  reconcile: Effect.fn(function* ({ news }) {
    const seconds = news.timeoutSeconds ?? 600;
    if (!Number.isFinite(seconds) || seconds <= 0)
      return yield* invalid('A positive timeout is required');
    return yield* release(news).pipe(
      Effect.timeout(seconds * 1000),
      Effect.catchTag('TimeoutError', () =>
        Effect.fail(
          new CoolifyError({
            reason: 'DeploymentTimeout',
            message:
              'Coolify timed out. Inspect the deployment before retrying. It may still be running.',
          }),
        ),
      ),
    );
  }),
  delete: () => Effect.void,
});
