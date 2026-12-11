import { Effect, Result, Schema, SchemaGetter, SchemaIssue } from "effect";

const textOr = (fallback: string) =>
  Schema.String.pipe(
    Schema.decodeTo(Schema.String, {
      decode: SchemaGetter.transform((text: string) =>
        text === "" ? fallback : text,
      ),
      encode: SchemaGetter.passthrough(),
    }),
    Schema.withDecodingDefault(Effect.succeed("")),
  );

/**
 * The Explorer's data bindings: non-empty OAuth credentials, defaults for
 * the tailnet and self device, and an explicit switch for PR previews.
 */
export const WorkerEnv = Schema.Struct({
  TAILSCALE_OAUTH_CLIENT_ID: Schema.NonEmptyString,
  TAILSCALE_OAUTH_CLIENT_SECRET: Schema.NonEmptyString,
  TAILSCALE_TAILNET: textOr("-"),
  EXPLORER_SELF_DEVICE: textOr(""),
  EXPLORER_PREVIEWS: Schema.optionalKey(Schema.Literals(["true", "false"])),
  EXPLORER_PREVIEW_TOKEN: Schema.optionalKey(Schema.String),
  EXPLORER_DEV_PORT: Schema.optionalKey(
    Schema.NumberFromString.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: 65535 }),
    ),
  ),
});

const decode = Schema.decodeUnknownResult(WorkerEnv, { errors: "all" });
const format = SchemaIssue.makeFormatterStandardSchemaV1({
  leafHook: () => "Invalid binding",
  checkHook: () => "Invalid binding",
});

/** Decode all Worker data settings, reporting invalid keys but never values. */
export const decodeWorkerEnv = (env: unknown) =>
  Result.mapError(decode(env), ({ issue }) => [
    ...new Set(
      format(issue).issues.map(({ path }) => String(path?.[0] ?? "WorkerEnv")),
    ),
  ]);
