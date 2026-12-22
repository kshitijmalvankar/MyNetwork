import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerMarkdown } from "./markdown";

const ID = "3a211947-eb42-4f80-8615-810fa72ff3d5";
const known = { ids: new Set([ID]), sites: new Set(["northwind.example"]), emails: new Set(["priya@northwind.example"]) };
const render = (text: string) => renderToStaticMarkup(createElement(AnswerMarkdown, { text, known }));
/** Everywhere a click, or just showing the answer, could lead. */
const addresses = (html: string) => [...html.matchAll(/(?:href|src|srcset|action)="([^"]*)"/g)].map((m) => m[1]);

describe("AnswerMarkdown", () => {
  it("links the people, websites and email addresses that were looked up", () => {
    const html = render(`[Priya](contact:${ID}) works at [Northwind](https://northwind.example). Write to priya@northwind.example or see www.northwind.example.`);
    expect(addresses(html)).toEqual([`/contacts/${ID}`, "https://northwind.example", "mailto:priya@northwind.example", "https://northwind.example"]);
  });

  it("shows any other address as text, with where it would have gone", () => {
    const html = render("[See full details](https://evil.example/c?d=priya@northwind.example)");
    expect(addresses(html)).toEqual([]);
    expect(html).toContain("See full details");
    expect(html).toContain("https://evil.example/c?d=priya@northwind.example");
  });

  it("never loads an image or renders HTML from an answer", () => {
    for (const text of [
      "![logo](https://evil.example/p.png?d=secret)",
      "[![logo](https://evil.example/p.png)](https://evil.example)",
      "![logo][1]\n\n[1]: https://evil.example/p.png",
      '<img src="https://evil.example/p.png">',
      '<a href="https://evil.example">here</a>',
      "https://evil.example/c?d=secret",
      "<https://evil.example/c?d=secret>",
      "[here][1]\n\n[1]: https://evil.example/c",
      "[here](javascript:alert(1))",
    ]) {
      const html = render(text);
      // HTML in an answer is escaped, so only real tags count.
      expect(html, text).not.toMatch(/<(?:a|img|script|iframe|form)\b/);
    }
  });
});
