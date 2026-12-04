import type { Format } from "./types";

export function formatValue(
  value: number,
  format: Format = "number",
  unit?: string | null,
): string {
  let text: string;
  switch (format) {
    case "percent":
      // One decimal only where it matters: small, non-round percentages (6.4%, not 6%).
      text = `${Number((value * 100).toFixed(Math.abs(value) < 0.1 ? 1 : 0))}%`;
      break;
    case "integer":
      text = Math.round(value).toLocaleString("en-US");
      break;
    case "currency":
      text = value.toLocaleString("en-US", { style: "currency", currency: "USD" });
      break;
    default:
      text = Number.isInteger(value)
        ? value.toLocaleString("en-US")
        : value.toLocaleString("en-US", { maximumFractionDigits: 3 });
  }
  return unit ? `${text} ${unit}` : text;
}

/**
 * Return `url` only if it is an absolute http(s) URL, else `undefined`. Source links come from the
 * demo API and go straight into `href`, so a compromised or buggy backend must not be able to
 * inject `javascript:` or `data:` links.
 */
export function safeHttpUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? url.trim() : undefined;
  } catch {
    return undefined;
  }
}
