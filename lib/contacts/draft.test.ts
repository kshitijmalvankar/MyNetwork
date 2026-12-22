import { describe, expect, it } from "vitest";
import { parseDraft } from "./draft";

describe("parseDraft", () => {
  it("splits an email into its subject and body", () => {
    expect(parseDraft("Subject: Good to meet you\n\nHi Jane,\n\nThanks for the chat.\n\nTest", "email")).toEqual({
      subject: "Good to meet you",
      body: "Hi Jane,\n\nThanks for the chat.\n\nTest",
      started: true,
    });
  });

  it("leaves out a remark before the message", () => {
    const remark = "I won't include the link in that note, so here is the message without it.\n\n";
    expect(parseDraft(`${remark}Subject: Hello\n\nHi Jane,\nThanks.`, "email")).toMatchObject({ subject: "Hello", body: "Hi Jane,\nThanks." });
    expect(parseDraft(`${remark}Hi Jane, thanks for the chat.`, "message").body).toBe("Hi Jane, thanks for the chat.");
  });

  it("waits for the message to begin while it's being written", () => {
    expect(parseDraft("I won't include", "email").started).toBe(false);
    expect(parseDraft("I won't include", "message").started).toBe(false);
    expect(parseDraft("Subject: He", "email")).toMatchObject({ subject: "He", body: "", started: true });
    expect(parseDraft("Hi Jane, th", "message")).toMatchObject({ body: "Hi Jane, th", started: true });
  });

  it("keeps everything when it can't tell where the message begins", () => {
    expect(parseDraft("नमस्ते जेन, मिलकर अच्छा लगा।", "message").body).toBe("नमस्ते जेन, मिलकर अच्छा लगा।");
    expect(parseDraft("Dear Jane,\nThanks.", "email")).toMatchObject({ subject: "", body: "Dear Jane,\nThanks." });
  });

  it("doesn't mistake the middle of a message for its start", () => {
    expect(parseDraft("Hello Jane,\nHi from Pune!", "message").body).toBe("Hello Jane,\nHi from Pune!");
    expect(parseDraft("Subject: One\n\nHi Jane,\nSubject: two", "email")).toMatchObject({ subject: "One", body: "Hi Jane,\nSubject: two" });
  });
});
