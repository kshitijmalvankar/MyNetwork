import { describe, expect, it } from "vitest";
import { answerLink } from "./links";

const ID = "3a211947-eb42-4f80-8615-810fa72ff3d5";
const known = { ids: new Set([ID]), sites: new Set(["northwind.example"]), emails: new Set(["priya@northwind.example"]) };

describe("answerLink", () => {
  it("links people and events the lookups returned, and nothing with a made-up id", () => {
    expect(answerLink(`contact:${ID}`, known)).toEqual({ kind: "page", href: `/contacts/${ID}` });
    expect(answerLink(`event:${ID}`, known)).toEqual({ kind: "page", href: `/events/${ID}` });
    expect(answerLink("contact:00000000-0000-4000-8000-000000000000", known)).toEqual({ kind: "text" });
  });

  it("links a saved website, using the saved address", () => {
    for (const url of ["https://northwind.example", "http://www.northwind.example/", "https://NORTHWIND.example"]) {
      expect(answerLink(url, known)).toEqual({ kind: "site", href: "https://northwind.example" });
    }
  });

  it("links a saved email address", () => {
    expect(answerLink("mailto:Priya@northwind.example", known)).toEqual({ kind: "email", href: "mailto:priya@northwind.example" });
  });

  it("never links an address that could carry something away", () => {
    for (const url of [
      "https://evil.example/c?d=priya@northwind.example",
      "https://evil.example",
      // A saved website with anything added to it.
      "https://northwind.example/?d=secret",
      "https://northwind.example/secret",
      "https://northwind.example/#secret",
      "https://northwind.example?",
      "https://secret@northwind.example",
      "https://northwind.example:8443",
      "https://secret.northwind.example",
      "https://northwind.example.evil.example",
      "//evil.example/c",
      "/api/export/contacts",
      "javascript:alert(1)",
      "data:text/html,hi",
      "mailto:priya@northwind.example?bcc=thief@evil.example",
      "mailto:thief@evil.example",
      "tel:+15550100",
      "",
    ]) {
      expect(answerLink(url, known).kind, url).toBe("text");
    }
  });
});
