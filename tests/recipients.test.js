import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatContactNode, resolveRecipients } from "../src/recipients.js";

describe("recipients resolution", () => {
  it("formats legacy contact properties", () => {
    assert.equal(
      formatContactNode({
        properties: { DisplayName: "Alice Dupont", PrimaryEmail: "alice@example.com" },
      }),
      '"Alice Dupont" <alice@example.com>'
    );
  });

  it("formats vCard 4.0 contacts", () => {
    const vCard = [
      "BEGIN:VCARD",
      "VERSION:4.0",
      "FN:Bob Martin",
      "EMAIL;PREF=1:bob@example.com",
      "END:VCARD",
    ].join("\r\n");

    assert.equal(formatContactNode({ properties: { vCard } }), '"Bob Martin" <bob@example.com>');
  });

  it("resolves mixed string, contact, and mailingList recipients", async () => {
    const fakeApi = {
      contacts: {
        get: async (id) =>
          id === "c1"
            ? { properties: { DisplayName: "Claire", PrimaryEmail: "claire@example.com" } }
            : null,
      },
      mailingLists: {
        listMembers: async (id) =>
          id === "ml1"
            ? [
                { properties: { PrimaryEmail: "dev1@example.com" } },
                { properties: { DisplayName: "Dev 2", PrimaryEmail: "dev2@example.com" } },
              ]
            : [],
      },
    };

    const resolved = await resolveRecipients(
      [
        "direct@example.com",
        { id: "c1", type: "contact" },
        { id: "ml1", type: "mailingList" },
      ],
      fakeApi
    );

    assert.deepEqual(resolved, [
      "direct@example.com",
      '"Claire" <claire@example.com>',
      "dev1@example.com",
      '"Dev 2" <dev2@example.com>',
    ]);
  });
});
