import * as Coolify from '@distilled.cloud/coolify';
import { FetchHttpClient } from 'effect/http';
import { Effect } from 'effect';
declare const CoolifyError_base: new <A extends Record<string, any> = {}>(args: import("effect/Types").VoidIfEmpty<{ readonly [P in keyof A as P extends "_tag" ? never : P]: A[P]; }>) => import("effect/Cause").YieldableError & {
    readonly _tag: "CoolifyError";
} & Readonly<A>;
/** Exposes the operation and error category without the API response or request body. */
export declare class CoolifyError extends CoolifyError_base<{
    readonly message: string;
    readonly reason: string;
}> {
}
export declare const invalid: (message: string) => CoolifyError;
declare function request<A, E extends {
    readonly _tag: string;
}, R>(operation: string, effect: Effect.Effect<A, E, R>): Effect.Effect<A, CoolifyError, Exclude<Exclude<R, Coolify.Retry.Retry>, FetchHttpClient.RequestInit>>;
export declare function read<A, E extends {
    readonly _tag: string;
}, R>(operation: string, effect: Effect.Effect<A, E, R>): Effect.Effect<A, CoolifyError, Exclude<Exclude<R, Coolify.Retry.Retry>, FetchHttpClient.RequestInit>>;
export declare const write: typeof request;
export declare function missing<A, R>(effect: Effect.Effect<A, CoolifyError, R>): Effect.Effect<A | undefined, CoolifyError, R>;
export declare const requireId: (id: string | undefined, resource: string) => Effect.Effect<string, never, never> | Effect.Effect<never, CoolifyError, never>;
export declare const marker: (instanceId: string) => string;
export declare function unique<A>(records: readonly A[], resource: string): Effect.Effect<never, CoolifyError, never> | Effect.Effect<A | undefined, never, never>;
export {};
