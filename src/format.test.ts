import { describe, expect, it } from "vitest";
import { formatValue, safeHttpUrl } from "./format";

it.each([
  [0.4364, "percent", "44%"],
  [0.064, "percent", "6.4%"],
  [4581, "integer", "4,581"],
  [0.4519, "number", "0.452"],
] as const)("formats %s as %s", (value, format, expected) => {
  expect(formatValue(value, format)).toBe(expected);
});

it("appends units", () => {
  expect(formatValue(30, "number", "years")).toBe("30 years");
});

describe("safeHttpUrl", () => {
  it("keeps http(s) URLs", () => {
    expect(safeHttpUrl("https://medlineplus.gov/a1c.html")).toBe(
      "https://medlineplus.gov/a1c.html",
    );
    expect(safeHttpUrl("http://example.com")).toBe("http://example.com");
  });

  it("drops script, data and malformed URLs", () => {
    for (const bad of [
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "data:text/html,x",
      "/a1c",
      "not a url",
      "",
      null,
    ]) {
      expect(safeHttpUrl(bad)).toBeUndefined();
    }
  });
});
