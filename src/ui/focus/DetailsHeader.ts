import type { Html } from "effect/ui/html";
import {
  FAMILY_LABELS,
  FamilyChip,
  iconForType,
  SidebarTitle,
  StatusDot,
} from "../components/index.ts";
import { familyOf } from "./layout.ts";
import type { Details } from "./model.ts";

/** The focused node's name over its family and presence, as the details panel heads it. */
export const DetailsHeader = <M>(h: Html.H<M>, details: Details) => {
  const { node, status } = details;
  const family = familyOf(node);
  return SidebarTitle(h, {
    title: node.name,
    mark: FamilyChip(h, { family, icon: iconForType(node.type) }),
    sub: [
      node.kind === "internet" ? "Exit-node traffic" : FAMILY_LABELS[family],
      status === null
        ? null
        : h.span
            .class("sidebar-presence")
            .children(StatusDot(h, { status: status.status }), status.label),
    ],
  });
};
