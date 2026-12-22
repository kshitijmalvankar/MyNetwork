// Decides what a link in an AI answer may point to. An answer can repeat text
// from a business card or a note, and that text could try to make the AI write a
// link that carries private details to another site. So the address the AI wrote
// is never used: a link opens only if it matches something already saved, and
// its address is built from the saved value. Pure and client-safe.

export type KnownLinks = {
  /** Ids of people and events. */
  ids: ReadonlySet<string>;
  /** Websites saved on contacts, as bare domains. */
  sites?: ReadonlySet<string>;
  emails?: ReadonlySet<string>;
};

export type AnswerLink =
  | { kind: "page" | "site" | "email"; href: string }
  /** Not a link. `address` is where it pointed, to show in full; none for a made-up id. */
  | { kind: "text"; address?: string };

const PAGE = /^(contact|event):([0-9a-f-]{36})$/i;

/** The domain of a plain home-page address: no path, query, port or sign-in details to hide anything in. */
function homePage(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const u = new URL(url);
  const plain = (u.protocol === "https:" || u.protocol === "http:") && u.pathname === "/" && !u.search && !u.hash && !u.port && !u.username && !u.password;
  return plain && !url.includes("?") && !url.includes("#") ? u.hostname.replace(/^www\./, "") : null;
}

export function answerLink(url: string, known: KnownLinks): AnswerLink {
  const page = PAGE.exec(url);
  if (page) {
    const id = page[2].toLowerCase();
    return known.ids.has(id) ? { kind: "page", href: `/${page[1].toLowerCase()}s/${id}` } : { kind: "text" };
  }
  const site = homePage(url);
  if (site && known.sites?.has(site)) return { kind: "site", href: `https://${site}` };
  if (/^mailto:/i.test(url)) {
    const address = url.slice("mailto:".length);
    return known.emails?.has(address.toLowerCase()) ? { kind: "email", href: `mailto:${address.toLowerCase()}` } : { kind: "text", address };
  }
  return { kind: "text", address: url || undefined };
}
