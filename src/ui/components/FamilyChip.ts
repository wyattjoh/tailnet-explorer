import type { Html } from "effect/ui/html";
import { Icon, type IconName } from "./Icon.ts";

export type Family = "admin" | "tagged" | "service" | "other" | "internet";

/** What a family is called, for badges, legends and descriptions. */
export const FAMILY_LABELS: Readonly<Record<Family, string>> = {
  admin: "Admin device",
  tagged: "Tagged device",
  service: "Tailscale Service",
  other: "Other device",
  internet: "Internet",
};

/** Each family's name in a word, where space is tight (the legend bar). */
export const FAMILY_SHORT_LABELS: Readonly<Record<Family, string>> = {
  admin: "Admin",
  tagged: "Tagged",
  service: "Service",
  other: "Other",
  internet: "Internet",
};

/**
 * The family's colour mark: a ring (a rounded square for a Service). With a
 * `label` it reads as a small inline pill, the mark beside the text. With
 * an `icon` the ring is a circle holding it.
 */
export const FamilyChip = <M>(
  h: Html.H<M>,
  options: {
    readonly family: Family;
    readonly label?: string;
    /** A device-kind icon in place of the dot. */
    readonly icon?: IconName;
  },
) =>
  h.span
    .class("family-chip")
    .attr("data-family", options.family)
    .attr("data-labeled", options.label === undefined ? "false" : "true")
    .attr("data-icon", options.icon === undefined ? undefined : "true")
    .children(
      options.icon === undefined
        ? h.span.class("family-mark").attr("aria-hidden", "true")
        : Icon(h, { name: options.icon }),
      options.label,
    );
