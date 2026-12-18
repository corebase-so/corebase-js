import {
  createClient,
  CorebaseClient,
  CorebaseClientOptions,
} from "@corebase-so/corebase-js";

import { createStorageFromOptions } from "./cookies";
import type {
  CookieMethodsBrowser,
  CookieMethodsBrowserDeprecated,
  CookieOptionsWithName,
} from "./types";
import { isBrowser, memoryLocalStorageAdapter } from "./utils";
import { VERSION } from "./version";
import { warnOnce } from "./warnOnce";
import { warnIfUsingDeprecatedAuthHelpersPackage } from "./warnDeprecatedPackage";

let cachedBrowserClient: CorebaseClient<any, any, any> | undefined;

/**
 * Creates a Corebase Client for use in a browser environment.
 *
 * In most cases you should not configure the `options.cookies` object, as this
 * is automatically handled for you. If you do customize this, prefer using the
 * `getAll` and `setAll` functions over `get`, `set` and `remove`. The latter
 * are deprecated due to being difficult to correctly implement and not
 * supporting some edge-cases. Both `getAll` and `setAll` (or both `get`, `set`
 * and `remove`) must be provided. Failing to provide the methods for setting
 * will throw an exception, and in previous versions of the library will result
 * in difficult to debug authentication issues such as random logouts, early
 * session termination or problems with inconsistent state.
 *
 * **The `auth.storage` option is ignored.** The session is always persisted via
 * cookies so that a server-rendered request can read it. Passing
 * `options.auth.storage` has no effect — a one-time console warning is logged
 * if you do. (`options.auth.userStorage` is still respected when `cookies.encode` is `"tokens-only"`.)
 * If you don't need the session to be readable server-side, use
 * `@corebase-so/corebase-js`'s `createClient` directly with your own `storage`
 * instead; `@corebase-so/ssr` isn't needed in that case.
 *
 * @param corebaseUrl The URL of the Corebase project.
 * @param corebaseKey The `anon` API key of the Corebase project.
 * @param options Various configuration options.
 *
 * @category Clients
 */
export function createBrowserClient<
  Database = any,
  SchemaName extends string & keyof Omit<Database, "__InternalCorebase"> =
    "public" extends keyof Omit<Database, "__InternalCorebase">
      ? "public"
      : string & keyof Omit<Database, "__InternalCorebase">,
>(
  corebaseUrl: string,
  corebaseKey: string,
  options?: CorebaseClientOptions<SchemaName> & {
    cookies?: CookieMethodsBrowser;
    cookieOptions?: CookieOptionsWithName;
    cookieEncoding?: "raw" | "base64url";
    isSingleton?: boolean;
  },
): CorebaseClient<Database, SchemaName>;

/**
 * @deprecated Please specify `getAll` and `setAll` cookie methods instead of
 * the `get`, `set` and `remove`. These will not be supported in the next major
 * version.
 */
export function createBrowserClient<
  Database = any,
  SchemaName extends string & keyof Omit<Database, "__InternalCorebase"> =
    "public" extends keyof Omit<Database, "__InternalCorebase">
      ? "public"
      : string & keyof Omit<Database, "__InternalCorebase">,
>(
  corebaseUrl: string,
  corebaseKey: string,
  options?: CorebaseClientOptions<SchemaName> & {
    cookies: CookieMethodsBrowserDeprecated;
    cookieOptions?: CookieOptionsWithName;
    cookieEncoding?: "raw" | "base64url";
    isSingleton?: boolean;
  },
): CorebaseClient<Database, SchemaName>;

export function createBrowserClient<
  Database = any,
  SchemaName extends string & keyof Omit<Database, "__InternalCorebase"> =
    "public" extends keyof Omit<Database, "__InternalCorebase">
      ? "public"
      : string & keyof Omit<Database, "__InternalCorebase">,
>(
  corebaseUrl: string,
  corebaseKey: string,
  options?: CorebaseClientOptions<SchemaName> & {
    cookies?: CookieMethodsBrowser | CookieMethodsBrowserDeprecated;
    cookieOptions?: CookieOptionsWithName;
    cookieEncoding?: "raw" | "base64url";
    isSingleton?: boolean;
  },
): CorebaseClient<Database, SchemaName> {
  warnIfUsingDeprecatedAuthHelpersPackage();

  // singleton client is created only if isSingleton is set to true, or if isSingleton is not defined and we detect a browser
  const shouldUseSingleton =
    options?.isSingleton === true ||
    ((!options || !("isSingleton" in options)) && isBrowser());

  if (shouldUseSingleton && cachedBrowserClient) {
    return cachedBrowserClient;
  }

  if (!corebaseUrl || !corebaseKey) {
    throw new Error(
      `@corebase-so/ssr: Your project's URL and API key are required to create a Corebase client!\n\nCheck your Corebase project's API settings to find these values\n\nhttps://corebase.so`,
    );
  }

  if (options?.auth?.storage) {
    warnOnce(
      "@corebase-so/ssr: createBrowserClient always manages the session via cookies, so the `auth.storage` option you passed is ignored. If you don't need the session to be readable on the server, use @corebase-so/corebase-js's createClient directly with your own `storage` instead.",
    );
  }

  const { storage } = createStorageFromOptions(
    {
      ...options,
      cookieEncoding: options?.cookieEncoding ?? "base64url",
    },
    false,
  );

  const client = createClient<Database, SchemaName>(corebaseUrl, corebaseKey, {
    // TODO: resolve type error
    ...(options as any),
    global: {
      ...options?.global,
      headers: {
        ...options?.global?.headers,
        "X-Client-Info": `corebase-ssr/${VERSION} createBrowserClient`,
      },
    },
    auth: {
      ...options?.auth,
      ...(options?.cookieOptions?.name
        ? { storageKey: options.cookieOptions.name }
        : null),
      flowType: "pkce",
      autoRefreshToken: options?.auth?.autoRefreshToken ?? isBrowser(),
      detectSessionInUrl: options?.auth?.detectSessionInUrl ?? isBrowser(),
      persistSession: options?.auth?.persistSession ?? true,
      storage,
      ...(options?.cookies &&
      "encode" in options.cookies &&
      options.cookies.encode === "tokens-only"
        ? {
            userStorage:
              options?.auth?.userStorage ??
              (isBrowser() ? window.localStorage : memoryLocalStorageAdapter()),
          }
        : null),
    },
  });

  if (shouldUseSingleton) {
    cachedBrowserClient = client;
  }

  return client;
}
