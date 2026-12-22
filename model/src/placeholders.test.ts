import { describe, expect, it } from "vitest";
import { parseTagPattern } from "./index";

describe("parseTagPattern", () => {
  it("assigns canonical names in sorted order without rewriting a generated tag", () => {
    expect(parseTagPattern("^{S1}{A}(R1:*)", ["A", "S1"])).toEqual({
      usedTags: ["A", "S1"],
      canonicalPattern: "^{S2}{S1}(R1:*)",
    });
  });

  it("allows the same tag once on each mate", () => {
    expect(parseTagPattern("^{BC}(R1:*)\\^{BC}(R2:*)", ["BC"])).toEqual({
      usedTags: ["BC"],
      canonicalPattern: "^{S1}(R1:*)\\^{S1}(R2:*)",
    });
  });

  it.each(["^{BC}N{0:2}(R1:*)\\^N{20}(R2:*)", "^{BC}N{2}TT(R1:*)", "^A{2}{BC}T{2}(R1:*)"])(
    "preserves repetition counts in %s",
    (pattern) => {
      expect(parseTagPattern(pattern, ["BC"])).toEqual({
        usedTags: ["BC"],
        canonicalPattern: pattern.replace("{BC}", "{S1}"),
      });
    },
  );

  it("preserves a declared numeric tag after a literal in a saved pattern", () => {
    expect(parseTagPattern("^A{2}{BC}(R1:*)", ["2", "BC"])).toEqual({
      usedTags: ["2", "BC"],
      canonicalPattern: "^A{S1}{S2}(R1:*)",
    });
  });

  it("allows a fixed repeat even when its number is a declared tag", () => {
    expect(parseTagPattern("^{BC}N{0:2}(R1:*)\\^N{20:20}(R2:*)", ["BC", "20"])).toEqual({
      usedTags: ["BC"],
      canonicalPattern: "^{S1}N{0:2}(R1:*)\\^N{20:20}(R2:*)",
    });
  });

  it("keeps repeats when the numeric tag also occurs explicitly", () => {
    expect(parseTagPattern("^{20}N{20}(R1:*)\\^N{20}{20}(R2:*)", ["20"])).toEqual({
      usedTags: ["20"],
      canonicalPattern: "^{S1}N{20}(R1:*)\\^N{20}{S1}(R2:*)",
    });
  });

  it.each(["^{BC}{BC}(R1:*)\\^(R2:*)", "^(R1:*)\\^{BC}N{BC}(R2:*)"])(
    "rejects duplicate tags on one mate in %s",
    (pattern) => {
      expect(parseTagPattern(pattern, ["BC"])).toMatchObject({
        error: expect.stringContaining("same read"),
      });
    },
  );

  it("rejects unknown tags", () => {
    expect(parseTagPattern("^{X}(R1:*)", ["BC"])).toMatchObject({
      error: expect.stringContaining("{X}"),
    });
  });
});
