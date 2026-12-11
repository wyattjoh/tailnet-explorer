/** An error's message, or the value as text. */
export const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);
