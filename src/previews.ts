import { Option, Schema } from "effect";
import { PolicyFromHujson, type Policy } from "./policy.ts";
import type { Snapshot } from "./snapshot.ts";

// PR policy previews: CI stores a pull request's policy file under its number
// (`PUT /api/previews/:number`), and the graph evaluates it in place of the
// live policy, against the live devices. Pure; the KV store and the routes
// are in `preview-store.ts` and `preview-route.ts`.

/** The largest policy file a preview takes, in UTF-8 bytes. */
export const MAX_POLICY_BYTES = 1024 * 1024;
/** The longest PR title a preview keeps, in characters. */
export const MAX_TITLE_LENGTH = 300;
/** The longest PR URL a preview keeps, in characters. */
export const MAX_URL_LENGTH = 2048;
/** A preview expires this long after its last upload, should CI miss the PR closing. */
export const PREVIEW_TTL_SECONDS = 30 * 24 * 60 * 60;

/**
 * A stored preview: the PR's policy file as written (HuJSON text), its
 * number, title, URL and head commit, and when it was last uploaded (ISO).
 */
export const PreviewRecord = Schema.Struct({
  policy: Schema.String,
  number: Schema.Number,
  title: Schema.String,
  url: Schema.String,
  headSha: Schema.String,
  updatedAt: Schema.String,
});
export type PreviewRecord = typeof PreviewRecord.Type;

/** A stored preview's KV value: JSON text of a `PreviewRecord`. */
export const StoredPreview = Schema.fromJsonString(PreviewRecord);

/** What the preview list shows of a preview: never its policy text. */
export const PreviewSummary = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  url: Schema.String,
  updatedAt: Schema.String,
});
export type PreviewSummary = typeof PreviewSummary.Type;

/** `GET /api/previews`'s body. */
export const PreviewList = Schema.Struct({
  previews: Schema.Array(PreviewSummary),
});

/** A record's summary for the list. */
export const summaryOf = ({
  number,
  title,
  url,
  updatedAt,
}: PreviewRecord): PreviewSummary => ({ number, title, url, updatedAt });

/** The KV key of a PR's preview. */
export const previewKey = (number: number) => `preview:${number}`;

/** A KV value as a record, or undefined when it does not decode. */
export const decodeStored = (text: string | null): PreviewRecord | undefined =>
  text === null
    ? undefined
    : Option.getOrUndefined(Schema.decodeUnknownOption(StoredPreview)(text));

/**
 * A PR number as a URL path segment or search value carries it: digits only,
 * no leading zero, at most a safe integer; anything else is undefined.
 */
export const previewNumber = (text: string | undefined): number | undefined => {
  if (text === undefined || !/^[1-9][0-9]{0,15}$/.test(text)) return undefined;
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : undefined;
};

/** Where the explorer shows a preview, from its own origin. */
export const previewUrl = (origin: string, number: number) =>
  `${origin}/?preview=${number}`;

const decodePolicy = Schema.decodeUnknownOption(PolicyFromHujson);

/** The policy text as a `Policy`, or undefined when it does not parse. */
export const parsePolicy = (text: string): Policy | undefined =>
  Option.getOrUndefined(decodePolicy(text));

/** The live snapshot with a preview's policy in place of the live one. */
export const withPreviewPolicy = (
  snapshot: Snapshot,
  policy: Policy,
  policyText: string,
): Snapshot => ({ ...snapshot, policy, policyText });

const UploadBody = Schema.Struct({
  policy: Schema.String,
  title: Schema.String,
  url: Schema.String,
  headSha: Schema.String,
});

const decodeUpload = Schema.decodeUnknownOption(
  Schema.fromJsonString(UploadBody),
);

/** A checked upload, or why it was refused (a 400's message). */
export type UploadCheck =
  | { readonly ok: true; readonly record: PreviewRecord }
  | { readonly ok: false; readonly error: string };

const refuse = (error: string): UploadCheck => ({ ok: false, error });

const isHttps = (text: string) => {
  try {
    return new URL(text).protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * Checks `PUT /api/previews/:number`: the number (path segment) and the JSON
 * body `{ policy, title, url, headSha }`. The policy must be at most
 * `MAX_POLICY_BYTES` and parse as a policy; the title is non-empty and
 * bounded; the URL is https and bounded; the head commit is a hex SHA.
 */
export const checkUpload = (
  segment: string | undefined,
  body: string,
  now: Date,
): UploadCheck => {
  const number = previewNumber(segment);
  if (number === undefined)
    return refuse("The PR number must be a positive integer.");
  const upload = Option.getOrUndefined(decodeUpload(body));
  if (upload === undefined)
    return refuse(
      "The body must be JSON with string policy, title, url and headSha.",
    );
  const { policy, title, url, headSha } = upload;
  if (new TextEncoder().encode(policy).byteLength > MAX_POLICY_BYTES)
    return refuse(`The policy is larger than ${MAX_POLICY_BYTES} bytes.`);
  if (parsePolicy(policy) === undefined)
    return refuse("The policy does not parse as a tailnet policy file.");
  const trimmed = title.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_TITLE_LENGTH)
    return refuse(`The title must be 1 to ${MAX_TITLE_LENGTH} characters.`);
  if (url.length > MAX_URL_LENGTH || !isHttps(url))
    return refuse(
      `The url must be an https URL of at most ${MAX_URL_LENGTH} characters.`,
    );
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(headSha))
    return refuse("The headSha must be a full lowercase hex commit SHA.");
  return {
    ok: true,
    record: {
      policy,
      number,
      title: trimmed,
      url,
      headSha,
      updatedAt: now.toISOString(),
    },
  };
};

/**
 * Whether an `Authorization` header carries the bearer `token`, compared in
 * constant time for any header of the same length. An empty `token` (none
 * configured) matches nothing.
 */
export const bearerMatches = (
  header: string | null,
  token: string,
): boolean => {
  if (token.length === 0 || header === null) return false;
  const match = /^Bearer (.+)$/.exec(header);
  if (match === null) return false;
  const given = new TextEncoder().encode(match[1]);
  const expected = new TextEncoder().encode(token);
  let difference = given.byteLength ^ expected.byteLength;
  for (let index = 0; index < expected.byteLength; index++)
    difference |= (given[index] ?? 0) ^ expected[index]!;
  return difference === 0;
};
