import { html } from "lit";
import { Markdown } from "@tweakpad/ui/react";

type MarkdownRenderers = NonNullable<Parameters<typeof Markdown>[0]["renderers"]>;

// Outbound links open in a new tab, as the help and export docs always have; in-document links
// keep the default behavior.
const RENDERERS: MarkdownRenderers = {
  link: (node, { children }) =>
    /^https?:/.test(node.url)
      ? html`<a href=${node.url} rel="noreferrer" target="_blank">${children()}</a>`
      : undefined,
};

/** A help or usage document rendered by the library's Markdown element. */
export function MarkdownDocument({ source }: { source: string }) {
  return <Markdown renderers={RENDERERS} size="sm" source={source} />;
}
