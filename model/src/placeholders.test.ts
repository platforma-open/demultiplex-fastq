import { describe, expect, it } from "vitest";
import { parsePlaceholders } from "./index";

describe("parsePlaceholders", () => {
  it("lists each tag once, in order of first appearance", () => {
    expect(parsePlaceholders("^{P5}{UMI}(R1:*)\\^(R2:*)")).toEqual({ used: ["P5", "UMI"] });
  });

  it("allows the same tag once on each mate", () => {
    expect(parsePlaceholders("^{BC}(R1:*)\\^{BC}(R2:*)")).toEqual({ used: ["BC"] });
  });

  it.each(["^{BC}N{0:2}(R1:*)\\^N{20}(R2:*)", "^{BC}N{2}TT(R1:*)", "^A{2}{BC}T{2}(R1:*)"])(
    "ignores repetition counts in %s",
    (pattern) => {
      expect(parsePlaceholders(pattern)).toEqual({ used: ["BC"] });
    },
  );

  it("distinguishes a numeric tag from a repetition of the same length", () => {
    expect(parsePlaceholders("^{20}N{20}(R1:*)")).toEqual({ used: ["20"] });
  });

  it("rejects a tag repeated on the same mate", () => {
    expect(parsePlaceholders("^{BC}{BC}(R1:*)\\^(R2:*)")).toEqual({
      used: ["BC"],
      duplicate: "BC",
    });
    expect(parsePlaceholders("^(R1:*)\\^{BC}N{BC}(R2:*)")).toEqual({
      used: ["BC"],
      duplicate: "BC",
    });
  });
});
