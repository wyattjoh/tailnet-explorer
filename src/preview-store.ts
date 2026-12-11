import { Context, Effect, Layer } from "effect";
import {
  decodeStored,
  previewKey,
  PREVIEW_TTL_SECONDS,
  type PreviewRecord,
} from "./previews.ts";

// Server only: the Worker's KV store for PR policy previews.

/** Where previews are kept: the `PREVIEWS` KV namespace, a fake in tests. */
export type PreviewStore = {
  get(number: number): Promise<PreviewRecord | undefined>;
  put(record: PreviewRecord): Promise<void>;
  remove(number: number): Promise<void>;
  list(): Promise<PreviewRecord[]>;
};

/** The part of a Workers KV namespace the store uses. */
export type KvNamespace = {
  get(key: string, type: "text"): Promise<string | null>;
  put(
    key: string,
    value: string,
    options: { expirationTtl: number },
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { prefix: string; cursor?: string }): Promise<{
    keys: { name: string }[];
    list_complete: boolean;
    cursor?: string;
  }>;
};

const PREFIX = "preview:";

/**
 * Previews in a KV namespace, one key per PR (`preview:<number>`), JSON
 * of a `PreviewRecord`, decoded on read (a value that does not decode
 * counts as absent). Each put expires after `PREVIEW_TTL_SECONDS`.
 */
export const kvPreviewStore = (kv: KvNamespace): PreviewStore => {
  const get = async (number: number) =>
    decodeStored(await kv.get(previewKey(number), "text"));
  const keys = async (cursor?: string): Promise<string[]> => {
    const page = await kv.list({
      prefix: PREFIX,
      ...(cursor === undefined ? {} : { cursor }),
    });
    const names = page.keys.map((key) => key.name);
    return page.list_complete || page.cursor === undefined
      ? names
      : [...names, ...(await keys(page.cursor))];
  };
  return {
    get,
    put: (record) =>
      kv.put(previewKey(record.number), JSON.stringify(record), {
        expirationTtl: PREVIEW_TTL_SECONDS,
      }),
    remove: (number) => kv.delete(previewKey(number)),
    list: async () => {
      const records = await Promise.all(
        (await keys()).map(async (name) =>
          decodeStored(await kv.get(name, "text")),
        ),
      );
      return records
        .filter((record) => record !== undefined)
        .sort((a, b) => b.number - a.number);
    },
  };
};

/** Why the preview store could not be used: 503, its message shown. */
export class PreviewStoreError extends Error {
  readonly status = 503;
  constructor(message: string) {
    super(message);
    this.name = "PreviewStoreError";
  }
}

const UNBOUND = new PreviewStoreError(
  "The preview store (the PREVIEWS KV binding) is not bound.",
);

/** A store with no KV behind it: every call fails 503. */
export const unboundStore: PreviewStore = {
  get: () => Promise.reject(UNBOUND),
  put: () => Promise.reject(UNBOUND),
  remove: () => Promise.reject(UNBOUND),
  list: () => Promise.reject(UNBOUND),
};

/** No previews at all: what `layerSource` uses when given no store. */
export const emptyStore: PreviewStore = {
  get: async () => undefined,
  put: async () => undefined,
  remove: async () => undefined,
  list: async () => [],
};

/**
 * The store, the CI token ("" when none is configured) and the Worker's own
 * URL ("" when unbound).
 */
export type PreviewSettings = {
  readonly store: PreviewStore;
  readonly token: string;
  readonly url: string;
};

const isKv = (value: unknown): value is KvNamespace =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { get?: unknown }).get === "function" &&
  typeof (value as { list?: unknown }).list === "function";

/**
 * The preview settings for this Worker env: `PREVIEWS`,
 * `EXPLORER_PREVIEW_TOKEN` and `EXPLORER_SELF_URL`.
 */
export const previewsOf = (env: unknown): PreviewSettings => {
  const bindings = (typeof env === "object" && env !== null ? env : {}) as {
    PREVIEWS?: unknown;
    EXPLORER_PREVIEW_TOKEN?: unknown;
    EXPLORER_SELF_URL?: unknown;
  };
  return {
    store: isKv(bindings.PREVIEWS)
      ? kvPreviewStore(bindings.PREVIEWS)
      : unboundStore,
    token:
      typeof bindings.EXPLORER_PREVIEW_TOKEN === "string"
        ? bindings.EXPLORER_PREVIEW_TOKEN
        : "",
    url:
      typeof bindings.EXPLORER_SELF_URL === "string"
        ? bindings.EXPLORER_SELF_URL
        : "",
  };
};

/**
 * The preview store and CI token as the upload routes read them, resolved
 * on first use (the Worker's env is imported lazily).
 */
export class Previews extends Context.Service<
  Previews,
  { readonly settings: Effect.Effect<PreviewSettings> }
>()("explorer/Previews") {}

/** `Previews` over these settings. */
export const layerPreviews = (settings: Effect.Effect<PreviewSettings>) =>
  Layer.succeed(Previews, Previews.of({ settings }));
