import type { Html } from "effect/ui/html";
import { Cluster } from "./Cluster.ts";
import { StatusDot } from "./StatusDot.ts";

/** A status dot with its text beside it. */
export const StatusLabel = <M>(
  h: Html.H<M>,
  options: { readonly status: string; readonly label: string },
) =>
  Cluster(h).children(StatusDot(h, { status: options.status }), options.label);
