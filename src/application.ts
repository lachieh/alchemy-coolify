import * as Api from '@distilled.cloud/coolify';
import { Unowned } from 'alchemy/AdoptPolicy';
import { isResolved } from 'alchemy/Diff';
import * as Provider from 'alchemy/Provider';
import { Resource } from 'alchemy/Resource';
import { Effect } from 'effect';
import { invalid, marker, missing, read, requireId, unique, write } from './api.js';
import type { Providers } from './providers.js';

export interface ApplicationProps {
  projectUuid: string;
  serverUuid: string;
  environmentName?: string;
  destinationUuid?: string;
  name: string;
  /** Registry and repository without a tag. */
  image: string;
  /** Leave unset if a separate Deployment owns the tag. */
  tag?: string;
  port: number;
  /** Comma-free Coolify origins. Omit to leave existing routes untouched. */
  domains?: readonly string[];
  /** Use "none" for a certificate already installed on the proxy. */
  certificateResolver?: string | null;
  /** An HTTP path checked on the exposed port. */
  healthCheckPath?: string;
}

export interface Application extends Resource<
  'Coolify.Application',
  ApplicationProps,
  {
    uuid: string;
    name: string;
    image: string;
    /** Changes on reconciliation. Use in Deployment.dependencies. */
    revision: string;
    configured: boolean;
  },
  never,
  Providers,
  { uuid: string }
> {}

/** Configures a pre-built Docker image without starting a deployment. */
export const Application = Resource<Application>('Coolify.Application', {
  defaultRemovalPolicy: 'retain',
});

export const getApp = Effect.fn('Coolify.getApplication')(function* (uuid: string) {
  yield* requireId(uuid, 'application');
  const app = yield* missing(read('get application', Api.getApplication({ uuid })));
  if (app && (app.uuid !== uuid || app.build_pack !== 'dockerimage'))
    return yield* invalid('Expected the selected Docker Image application');
  return app;
});

const environment = (p: ApplicationProps) => p.environmentName ?? 'production';

const findApp = Effect.fn('Coolify.findApplication')(function* (props: ApplicationProps) {
  yield* requireId(props.projectUuid, 'project');
  const env = yield* read(
    'get environment',
    Api.getEnvironmentByNameOrUuid({
      uuid: props.projectUuid,
      environment_name_or_uuid: environment(props),
    }),
  );
  if (!env.id) return yield* invalid('Missing environment ID');
  const apps = yield* read('list applications', Api.listApplications({}));
  const found = yield* unique(
    apps.filter((a) => a.environment_id === env.id && a.name === props.name),
    'application',
  );
  if (found) return yield* getApp(yield* requireId(found.uuid, 'application'));
});

const configured = (app: Api.Application, props: ApplicationProps) =>
  app.name === props.name &&
  app.docker_registry_image_name === props.image &&
  (!props.tag || app.docker_registry_image_tag === props.tag) &&
  app.ports_exposes === String(props.port) &&
  (!props.domains ||
    (app.fqdn ?? '').split(',').sort().join(',') === [...props.domains].sort().join(',')) &&
  (props.certificateResolver === undefined ||
    app.settings?.traefik_certificate_resolver === props.certificateResolver) &&
  app.settings?.is_auto_deploy_enabled === false &&
  app.settings.is_preview_deployments_enabled === false &&
  app.health_check_enabled === !!props.healthCheckPath &&
  (!props.healthCheckPath ||
    (app.health_check_path === props.healthCheckPath &&
      app.health_check_port === String(props.port)));

const attributes = Effect.fn(function* (
  app: Api.Application,
  revision: string,
  props?: ApplicationProps,
) {
  if (!app.name || !app.docker_registry_image_name)
    return yield* invalid('Missing Docker Image application details');
  return {
    uuid: yield* requireId(app.uuid, 'application'),
    name: app.name,
    image: app.docker_registry_image_name,
    revision,
    configured: props ? configured(app, props) : true,
  };
});

function placementChanged(a: ApplicationProps, b: ApplicationProps) {
  return (
    a.serverUuid !== b.serverUuid ||
    a.projectUuid !== b.projectUuid ||
    a.destinationUuid !== b.destinationUuid ||
    environment(a) !== environment(b)
  );
}

export const applicationProvider = Provider.succeed(Application, {
  stables: ['uuid'],
  nuke: { skip: true },
  lookup: Effect.fn(function* ({ uuid }) {
    const app = yield* getApp(uuid);
    if (app) return yield* attributes(app, uuid);
  }),
  list: Effect.fn(function* () {
    const apps = yield* read('list applications', Api.listApplications({}));
    return yield* Effect.forEach(
      apps.filter((a) => a.build_pack === 'dockerimage'),
      (a) => attributes(a, a.uuid ?? ''),
    );
  }),
  read: Effect.fn(function* ({ olds, output, instanceId }) {
    const app = output ? yield* getApp(output.uuid) : yield* findApp(olds);
    if (!app) return;
    const attrs = yield* attributes(app, output?.revision ?? instanceId, olds);
    return output || app.description === marker(instanceId) ? attrs : Unowned(attrs);
  }),
  diff: Effect.fn(function* ({ news, olds, output }) {
    if (!isResolved(news)) return;
    if (olds && placementChanged(olds, news)) return { action: 'replace' };
    if (output && !output.configured) return { action: 'update' };
  }),
  reconcile: Effect.fn(function* ({ news, olds, output, instanceId }) {
    if (output && olds && placementChanged(olds, news))
      return yield* invalid('Replace the application to change its placement');
    if (
      !news.name.trim() ||
      !news.image.trim() ||
      (news.tag !== undefined && !/^[\w][\w.-]{0,127}$/.test(news.tag)) ||
      !Number.isInteger(news.port) ||
      news.port < 1 ||
      news.port > 65535 ||
      news.domains?.some((d) => !/^https?:\/\/[^,\s]+$/.test(d)) ||
      (news.healthCheckPath !== undefined && !news.healthCheckPath.startsWith('/'))
    )
      return yield* invalid('Check the application name, image, port, domains and health path');
    yield* requireId(news.serverUuid, 'server');
    if (news.destinationUuid) yield* requireId(news.destinationUuid, 'destination');
    const settings = {
      name: news.name,
      description: marker(instanceId),
      docker_registry_image_name: news.image,
      docker_registry_image_tag: news.tag,
      ports_exposes: String(news.port),
      domains: news.domains?.join(','),
      is_preview_deployments_enabled: false,
      traefik_certificate_resolver: news.certificateResolver,
      instant_deploy: false,
      health_check_enabled: !!news.healthCheckPath,
      health_check_path: news.healthCheckPath,
      health_check_port: news.healthCheckPath ? String(news.port) : undefined,
    };
    let uuid = output?.uuid;
    if (!uuid) {
      const existing = yield* findApp(news);
      if (existing && existing.description !== settings.description)
        return yield* invalid('A different application already uses this name');
      const result =
        existing ??
        (yield* write(
          'create application',
          Api.createDockerimageApplication({
            ...settings,
            project_uuid: news.projectUuid,
            server_uuid: news.serverUuid,
            environment_name: environment(news),
            destination_uuid: news.destinationUuid,
            autogenerate_domain: false,
          }),
        ));
      uuid = yield* requireId(result.uuid, 'application');
    }
    // is_auto_deploy_enabled is only in the update schema for Docker Image apps.
    yield* write(
      'configure application',
      Api.updateApplicationByUuid({ uuid, ...settings, is_auto_deploy_enabled: false }),
    );
    const saved = yield* getApp(uuid);
    if (!saved || !configured(saved, news))
      return yield* invalid(
        'Coolify did not persist the requested image, routes, health check or deployment settings',
      );
    return yield* attributes(saved, crypto.randomUUID(), news);
  }),
  delete: ({ output }) =>
    missing(
      write(
        'delete application',
        Api.deleteApplication({
          uuid: output.uuid,
          delete_volumes: false,
          delete_backups: false,
          delete_connected_networks: false,
          docker_cleanup: false,
        }),
      ),
    ).pipe(Effect.asVoid),
});
