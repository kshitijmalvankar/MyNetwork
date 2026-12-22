import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `))?.split(" ").slice(1) ?? [];

describe("buildCsp", () => {
  const csp = buildCsp("abc123", "https://ref.supabase.co", false);

  it("only runs scripts that carry this request's nonce", () => {
    expect(directive(csp, "script-src")).toContain("'nonce-abc123'");
    expect(directive(csp, "script-src")).not.toContain("'unsafe-inline'");
    expect(directive(csp, "script-src")).not.toContain("'unsafe-eval'");
  });

  it("keeps images and requests to the app and its own database", () => {
    expect(directive(csp, "img-src")).toEqual(["'self'", "blob:", "data:"]);
    expect(directive(csp, "connect-src")).toEqual(["'self'", "https://ref.supabase.co", "wss://ref.supabase.co", "https://challenges.cloudflare.com"]);
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("allows live updates from a local database, which has no HTTPS", () => {
    expect(directive(buildCsp("abc123", "http://127.0.0.1:54321", false), "connect-src")).toContain("ws://127.0.0.1:54321");
  });
});
