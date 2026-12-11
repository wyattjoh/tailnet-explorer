/** What a line's edge labels say, as one entry per port spec or SSH rule. */
export const portSpecs = (labels: readonly string[]): readonly string[] => [
  ...new Set(
    labels.flatMap((label) =>
      // An SSH or Funnel label lists its logins or ports after one prefix.
      /^(ssh|funnel) /.test(label)
        ? [label]
        : label
            .split(",")
            .flatMap((part) => (part.trim() === "" ? [] : [part.trim()])),
    ),
  ),
];

/** The badges that fit a row's budget of characters, and how many were left out. */
export const fitBadges = (
  specs: readonly string[],
  budget = 32,
): { readonly shown: readonly string[]; readonly more: number } => {
  let used = 0;
  const shown: string[] = [];
  for (const spec of specs) {
    // The first always shows (the row cuts it short); the rest need room.
    if (shown.length > 0 && used + spec.length > budget) break;
    shown.push(spec);
    used += spec.length;
  }
  return { shown, more: specs.length - shown.length };
};
