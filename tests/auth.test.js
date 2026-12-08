import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  clearPersistedTokens,
  clearToken,
  getTokenStatus,
  saveToken,
  withZimbraAuth,
} from "../src/auth.js";
import { SoapFaultError } from "../src/zimbra.js";

function createMemoryArea() {
  const store = new Map();
  return {
    async get(key) {
      if (typeof key === "string") {
        return store.has(key) ? { [key]: structuredClone(store.get(key)) } : {};
      }
      return {};
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        store.set(k, structuredClone(v));
      }
    },
    async remove(key) {
      store.delete(key);
    },
    _raw: store,
  };
}

describe("multi-account token storage", () => {
  const originalBrowser = globalThis.browser;
  let sessionArea;
  let localArea;

  beforeEach(() => {
    sessionArea = createMemoryArea();
    localArea = createMemoryArea();
    globalThis.browser = {
      storage: {
        session: sessionArea,
        local: localArea,
      },
      cookies: {
        remove: async () => {},
      },
    };
  });

  afterEach(() => {
    globalThis.browser = originalBrowser;
  });

  it("keeps tokens in session storage only when persistToken is false", async () => {
    const exp = Date.now() + 3600_000;
    await saveToken("https://mail.example.com", "alice@example.com", "tok-a", exp, false);
    await saveToken("https://mail.example.com", "bob@example.com", "tok-b", exp, false);

    const a = await getTokenStatus("https://mail.example.com", "alice@example.com", false);
    const b = await getTokenStatus("https://mail.example.com", "bob@example.com", false);

    assert.equal(a.authenticated, true);
    assert.equal(a.token, "tok-a");
    assert.equal(b.authenticated, true);
    assert.equal(b.token, "tok-b");
    assert.equal(localArea._raw.size, 0);
  });

  it("restores persisted token into session storage when persistToken is true", async () => {
    const exp = Date.now() + 3600_000;
    await saveToken("https://mail.example.com", "alice@example.com", "tok-persist", exp, true);
    sessionArea._raw.clear();

    const status = await getTokenStatus("https://mail.example.com", "alice@example.com", true);
    assert.equal(status.authenticated, true);
    assert.equal(status.token, "tok-persist");
    assert.equal(status.storage, "local");

    await clearPersistedTokens();
    sessionArea._raw.clear();
    const afterClear = await getTokenStatus("https://mail.example.com", "alice@example.com", true);
    assert.equal(afterClear.authenticated, false);
  });

  it("rejects expired tokens and clears token on AUTH_EXPIRED", async () => {
    await saveToken("https://mail.example.com", "alice@example.com", "tok-old", Date.now() + 3600_000, false);

    await assert.rejects(
      () =>
        withZimbraAuth("https://mail.example.com", "alice@example.com", false, { interactive: false }, async () => {
          throw new SoapFaultError("expired", "service.AUTH_EXPIRED");
        }),
      SoapFaultError
    );

    const status = await getTokenStatus("https://mail.example.com", "alice@example.com", false);
    assert.equal(status.authenticated, false);

    await clearToken("https://mail.example.com", "alice@example.com");
  });
});
