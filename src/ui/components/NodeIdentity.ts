import type { Html } from "effect/ui/html";
import { Chip } from "./Chip.ts";
import { FamilyChip, type Family } from "./FamilyChip.ts";
import { iconForType } from "./Icon.ts";
import { Skeleton } from "./Skeleton.ts";

/**
 * A device or Service's mark and name, with its tags (or, with none, the
 * `fallback` such as its owner) under the name.
 */
export const NodeIdentity = <M>(
  h: Html.H<M>,
  options: {
    readonly family: Family;
    readonly type: string;
    readonly name: string;
    readonly tags: readonly string[];
    readonly fallback: string;
  },
) =>
  h.span.class("node-identity").children(
    FamilyChip(h, {
      family: options.family,
      icon: iconForType(options.type),
    }),
    h.span
      .class("node-name")
      .children(
        options.name,
        h.span
          .class("node-sub")
          .children(
            options.tags.length > 0
              ? options.tags.map((tag) => Chip(h, { label: tag }).key(tag))
              : options.fallback,
          ),
      ),
  );

/** `NodeIdentity`'s layout with the chip, the name and the line under it still to come. */
export const NodeIdentityPlaceholder = <M>(
  h: Html.H<M>,
  options: {
    readonly name: "xs" | "sm" | "md" | "lg";
    readonly sub: "xs" | "sm" | "md" | "lg";
  },
) =>
  h.span
    .class("node-identity")
    .children(
      Skeleton(h, { shape: "circle" }),
      h.span
        .class("node-name")
        .children(
          Skeleton(h, { width: options.name }),
          h.span
            .class("node-sub")
            .children(Skeleton(h, { width: options.sub })),
        ),
    );
