import { describe, expect, it } from "bun:test";

import { throwawayLocalPart } from "../../worker/words";

describe("throwawayLocalPart", () => {
  it("is adjective-noun-four digits, and random", () => {
    const parts = Array.from({ length: 200 }, () => throwawayLocalPart());

    for (const part of parts) {
      expect(part).toMatch(/^[a-z]+-[a-z]+-[1-9]\d{3}$/u);
    }

    expect(new Set(parts).size).toBeGreaterThan(195);
  });
});
