import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  SoapFaultError,
  extractInlineDataImages,
  htmlToPlainText,
  normalizeBaseUrl,
  parseAddress,
  pingZimbra,
  rankContacts,
  zimbraAuth,
  zimbraAutoComplete,
  zimbraSendMessage,
} from "../src/zimbra.js";

describe("zimbra helpers", () => {
  it("normalizes base URLs", () => {
    assert.equal(normalizeBaseUrl("webmail.exemple.fr/"), "https://webmail.exemple.fr");
    assert.equal(normalizeBaseUrl("https://mail.test.org///"), "https://mail.test.org");
    assert.equal(normalizeBaseUrl("http://localhost:8080/"), "http://localhost:8080");
    assert.equal(normalizeBaseUrl("   "), "");
  });

  it("upgrades http:// to https:// except on loopback, and refuses other schemes", () => {
    assert.equal(normalizeBaseUrl("http://mail.example.com/"), "https://mail.example.com");
    assert.equal(normalizeBaseUrl("HTTP://mail.example.com:8443"), "https://mail.example.com:8443");
    assert.equal(normalizeBaseUrl("http://127.0.0.1:7071"), "http://127.0.0.1:7071");
    assert.equal(normalizeBaseUrl("ftp://mail.example.com"), "");
    assert.equal(normalizeBaseUrl("ws://mail.example.com"), "");
  });

  it("parses RFC 5322 addresses", () => {
    assert.deepEqual(parseAddress("alice@example.com"), { a: "alice@example.com" });
    assert.deepEqual(parseAddress("Alice Dupont <alice@example.com>"), {
      a: "alice@example.com",
      p: "Alice Dupont",
    });
    assert.deepEqual(parseAddress('"Bob, Jr." <bob@example.com>'), {
      a: "bob@example.com",
      p: "Bob, Jr.",
    });
    assert.equal(parseAddress("not-an-email"), null);
  });

  it("detects auth expiration faults", () => {
    assert.equal(new SoapFaultError("expired", "service.AUTH_EXPIRED").isAuthExpired(), true);
    assert.equal(new SoapFaultError("required", "service.AUTH_REQUIRED").isAuthExpired(), true);
    assert.equal(new SoapFaultError("invalid authToken").isAuthExpired(), true);
    assert.equal(new SoapFaultError("mailbox full", "mail.QUOTA_EXCEEDED").isAuthExpired(), false);
  });

  it("extracts inline base64 data images to cid references", () => {
    const png1x1 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const html = `<p>Bonjour</p><img alt="pic" src="data:image/png;base64,${png1x1}">`;
    const res = extractInlineDataImages(html);

    assert.equal(res.inlineImages.length, 1);
    assert.equal(res.inlineImages[0].mimeType, "image/png");
    assert.match(res.html, /src="cid:inline-1-\d+@zimbra-soap-connector"/);
    assert.ok(!res.html.includes("data:image/png"));
  });

  it("converts HTML to readable plain text", () => {
    assert.equal(htmlToPlainText("<p>Ligne 1<br>Ligne 2</p><p>Fin</p>"), "Ligne 1\nLigne 2\n\nFin");
  });

  it("ranks autocomplete contacts by relevance", () => {
    const ranked = rankContacts(
      [
        { email: "zoe@example.com", displayName: "Zoe Martin" },
        { email: "alice@example.com", displayName: "Alice Dupont" },
        { email: "dupont@example.com", displayName: "Jean Dupont", lastName: "Dupont" },
      ],
      "dup"
    );
    assert.equal(ranked[0].email, "dupont@example.com");
    assert.equal(ranked[1].email, "alice@example.com");
  });
});

describe("zimbra SOAP network calls", () => {
  const originalFetch = globalThis.fetch;
  const originalBrowser = globalThis.browser;
  let calls;

  beforeEach(() => {
    calls = [];
    globalThis.browser = {
      cookies: {
        set: async (cookie) => {
          calls.push({ kind: "cookie", cookie });
        },
      },
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.browser = originalBrowser;
  });

  it("pingZimbra treats AUTH_REQUIRED fault as reachable", async () => {
    globalThis.fetch = async (url, init) => {
      calls.push({ kind: "fetch", url, init });
      return new Response(
        JSON.stringify({
          Body: {
            Fault: {
              Reason: { Text: "no valid authtoken present" },
              Detail: { Error: { Code: "service.AUTH_REQUIRED" } },
            },
          },
        }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    };

    const res = await pingZimbra("https://mail.example.com");
    assert.equal(res.ok, true);
    assert.equal(typeof res.latencyMs, "number");
  });

  it("zimbraAuth extracts token and lifetime", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          Body: {
            AuthResponse: {
              authToken: [{ _content: "tok-123" }],
              lifetime: 7200000,
            },
          },
        }),
        { status: 200 }
      );

    const res = await zimbraAuth("https://mail.example.com", "alice@example.com", "secret");
    assert.equal(res.token, "tok-123");
    assert.ok(res.expiresAt > Date.now() + 7000000);
  });

  it("zimbraAutoComplete deduplicates and normalizes contacts", async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          Body: {
            AutoCompleteResponse: {
              match: [
                { email: '"Alice D." <alice@example.com>', display: "Alice Dupont", first: "Alice", last: "Dupont" },
                { email: "ALICE@example.com", display: "Duplicate" },
                { email: "bob@example.com" },
              ],
            },
          },
        }),
        { status: 200 }
      );

    const contacts = await zimbraAutoComplete("https://mail.example.com", "tok", "al");
    assert.equal(contacts.length, 2);
    assert.equal(contacts[0].email, "alice@example.com");
    assert.equal(contacts[0].displayName, "Alice Dupont");
    assert.equal(contacts[1].email, "bob@example.com");
  });

  it("zimbraSendMessage uploads attachments and inline images and sends SendMsgRequest", async () => {
    let uploadIndex = 0;
    globalThis.fetch = async (url, init) => {
      calls.push({ kind: "fetch", url, init });
      if (url.includes("/service/upload")) {
        uploadIndex += 1;
        return new Response(`200,'null','aid-${uploadIndex}'`, { status: 200 });
      }
      return new Response(
        JSON.stringify({ Body: { SendMsgResponse: { m: [{ id: "42" }] } } }),
        { status: 200 }
      );
    };

    const png1x1 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const file = new File(["hello"], "report.pdf", { type: "application/pdf" });

    await zimbraSendMessage("https://mail.example.com", "tok-123", {
      from: '"Alice" <alice@example.com>',
      to: ["Bob <bob@example.com>"],
      cc: ["carol@example.com"],
      bcc: ["secret@example.com"],
      subject: "Test complet",
      isPlainText: false,
      body: `<p>Salut</p><img src="data:image/png;base64,${png1x1}">`,
      inReplyTo: "<orig@example.com>",
      customHeaders: [{ name: "X-Custom", value: "yes" }],
      attachments: [file],
    });

    const soapFetch = calls.find((c) => c.kind === "fetch" && c.url.endsWith("/service/soap"));
    assert.ok(soapFetch);
    const payload = JSON.parse(soapFetch.init.body);
    const m = payload.Body.SendMsgRequest.m;

    assert.equal(m.su._content, "Test complet");
    assert.equal(m.irt._content, "<orig@example.com>");
    assert.deepEqual(m.header, [{ name: "X-Custom", _content: "yes" }]);
    assert.equal(m.attach.aid, "aid-2");
    assert.equal(m.e.length, 4);
    assert.equal(m.mp[0].ct, "multipart/alternative");
    assert.equal(m.mp[0].mp[1].ct, "multipart/related");
    assert.equal(m.mp[0].mp[1].mp[1].attach.aid, "aid-1");
  });
});
