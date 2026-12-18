import * as Coolify from '@distilled.cloud/coolify';
import { FetchHttpClient } from 'effect/http';
import { Data, Effect, Schedule } from 'effect';

/** Exposes the operation and error category without the API response or request body. */
export class CoolifyError extends Data.TaggedError('CoolifyError')<{
  readonly message: string;
  readonly reason: string;
}> {}

export const invalid = (message: string) =>
  new CoolifyError({ message, reason: 'InvalidConfiguration' });

const transient = new Set([
  'TooManyRequests',
  'BadGateway',
  'GatewayTimeout',
  'ServiceUnavailable',
  'HttpClientError',
  'TimeoutError',
]);
const backoff = Schedule.exponential('300 millis').pipe(Schedule.jittered);

function request<A, E extends { readonly _tag: string }, R>(
  operation: string,
  effect: Effect.Effect<A, E, R>,
) {
  return effect.pipe(
    Coolify.Retry.none,
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: 'error' }),
    Effect.timeout('30 seconds'),
    Effect.mapError(
      ({ _tag }) =>
        new CoolifyError({ reason: _tag, message: `Coolify ${operation} failed (${_tag})` }),
    ),
  );
}

export function read<A, E extends { readonly _tag: string }, R>(
  operation: string,
  effect: Effect.Effect<A, E, R>,
) {
  return request(operation, effect).pipe(
    Effect.retry({ schedule: backoff, times: 3, while: (e) => transient.has(e.reason) }),
  );
}

// Writes are never replayed automatically. A lost response can follow a successful POST.
export const write = request;

export function missing<A, R>(effect: Effect.Effect<A, CoolifyError, R>) {
  return effect.pipe(
    Effect.catchIf(
      (error) => error.reason === 'NotFound',
      () => Effect.undefined,
    ),
  );
}

export const requireId = (id: string | undefined, resource: string) =>
  id && /^[a-z0-9_-]+$/i.test(id)
    ? Effect.succeed(id)
    : Effect.fail(invalid(`Invalid or missing ${resource} UUID`));

export const marker = (instanceId: string) => `Managed by Alchemy [${instanceId}]`;

export function unique<A>(records: readonly A[], resource: string) {
  return records.length > 1
    ? Effect.fail(invalid(`Ambiguous ${resource}. Use a unique name.`))
    : Effect.succeed(records[0]);
}
