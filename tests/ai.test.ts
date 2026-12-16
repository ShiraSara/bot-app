import { describe, expect, it } from "vitest";
import { suggestedModel } from "../src/worker/ai";

describe("gemini model fallback", () => {
  it("follows the replacement Google names in the error", () => {
    expect(
      suggestedModel(
        "Gemini: This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite for the latest features and improvements.",
      ),
    ).toBe("gemini-3.5-flash-lite");
  });
  it("ignores other errors", () => {
    expect(suggestedModel("Gemini: API key not valid")).toBeNull();
  });
});
