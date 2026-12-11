/** The details panel's sections that fold, in order. */
export const DETAILS_SECTIONS = [
  "attributes",
  "hosts",
  "outbound",
  "inbound",
  "capabilities",
] as const;
export type DetailsSection = (typeof DETAILS_SECTIONS)[number];

/** The folded sections with `section` folded or unfolded; open is the default. */
export const toggleSection = (
  collapsed: readonly DetailsSection[],
  section: DetailsSection,
): readonly DetailsSection[] =>
  collapsed.includes(section)
    ? collapsed.filter((item) => item !== section)
    : [...collapsed, section];
