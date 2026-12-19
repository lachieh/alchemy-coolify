export class Instance {
  project?: Record<string, unknown>;
  app?: Record<string, unknown>;
  volume?: Record<string, unknown>;
  variable?: Record<string, unknown>;
  deployments = 0;
  status = 'finished';
  rejectStart = false;
  ignoreResolver = false;
  writes: string[] = [];
  requests: string[] = [];
  createdWithInstantDeploy?: unknown;
  deploymentSnapshot?: { volume: boolean; variable: boolean; tag: unknown };
  readonly fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    if (request.headers.get('authorization') !== 'Bearer test-token')
      return Response.json({ message: 'Token rejected' }, { status: 401 });
    const url = new URL(request.url);
    const body = await request.text();
    const fields: Record<string, unknown> = body ? JSON.parse(body) : {};
    const path = request.method + ' ' + url.pathname.replace(/^\/api\/v1/, '');
    this.requests.push(path);
    if (request.method !== 'GET') this.writes.push(path);
    const ok = (data: unknown, status = 200) =>
      data
        ? Response.json(data, { status })
        : Response.json({ message: 'Not found' }, { status: 404 });
    if (typeof fields.description === 'string' && !/^[A-Za-z0-9 _().-]+$/.test(fields.description))
      return Response.json({ message: 'Invalid resource description' }, { status: 422 });
    switch (path) {
      case 'GET /projects':
        return ok(this.project ? [this.project] : []);
      case 'POST /projects':
        this.project = { ...fields, uuid: 'prj' };
        return ok({ uuid: 'prj' }, 201);
      case 'PATCH /projects/prj':
        Object.assign(this.project!, fields);
        return ok({ uuid: 'prj' });
      case 'GET /projects/prj':
        return ok(this.project);
      case 'GET /projects/prj/production':
        return ok({ id: 1, name: 'production', uuid: 'env' });
      case 'GET /applications':
        return ok(this.app ? [this.app] : []);
      case 'POST /applications/dockerimage': {
        this.createdWithInstantDeploy = fields.instant_deploy;
        this.app = {
          ...fields,
          build_pack: 'dockerimage',
          uuid: 'app',
          environment_id: 1,
          status: 'running:healthy',
          fqdn: fields.domains,
        };
        return ok({ uuid: 'app' }, 201);
      }
      case 'GET /applications/app':
        return ok(this.app);
      case 'PATCH /applications/app': {
        const app = this.app!;
        Object.assign(app, fields);
        if ('domains' in fields) app.fqdn = fields.domains;
        app.settings = {
          is_auto_deploy_enabled: app.is_auto_deploy_enabled,
          is_preview_deployments_enabled: app.is_preview_deployments_enabled,
          traefik_certificate_resolver: this.ignoreResolver
            ? null
            : app.traefik_certificate_resolver,
        };
        return ok({ uuid: 'app' });
      }
      case 'GET /applications/app/storages':
        return ok({ persistent_storages: this.volume ? [this.volume] : [], file_storages: [] });
      case 'POST /applications/app/storages':
        this.volume = {
          ...fields,
          uuid: 'vol',
          id: 20,
          name: 'app-' + fields.name,
          host_path: null,
        };
        return ok(this.volume, 201);
      case 'PATCH /applications/app/storages':
        if (fields.id !== 20 || 'name' in fields) return ok(undefined);
        Object.assign(this.volume!, fields);
        return ok(this.volume);
      case 'GET /applications/app/envs':
        return ok(this.variable ? [this.variable] : []);
      case 'POST /applications/app/envs':
        this.variable = { ...fields, uuid: 'key' };
        return ok({ uuid: 'key' }, 201);
      case 'PATCH /applications/app/envs':
        Object.assign(this.variable!, fields);
        return ok(this.variable);
      case 'POST /deploy': {
        if (url.searchParams.get('uuid') !== 'app') return ok(undefined);
        this.deployments++;
        this.deploymentSnapshot = {
          volume: !!this.volume,
          variable: !!this.variable,
          tag: this.app?.docker_registry_image_tag,
        };
        if (this.rejectStart) return ok({ message: 'do-not-log-response-body' }, 503);
        return ok({ deployments: [{ deployment_uuid: 'rollout', resource_uuid: 'app' }] });
      }
      case 'GET /deployments/rollout':
        return ok({
          deployment_uuid: 'rollout',
          status: this.status,
          logs: 'do-not-log-response-body',
        });
      case 'DELETE /applications/app/storages/vol':
        this.volume = undefined;
        return ok({ message: 'ok' });
      default:
        return ok(undefined);
    }
  };
}
