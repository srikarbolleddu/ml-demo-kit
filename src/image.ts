import { DemoApiError } from "./client";
import type { ImageInputSpec } from "./types";

/**
 * Check an upload against the schema, then center-crop it to a square and resize it to
 * `spec.size` pixels in the browser. Only this small JPEG is sent, never the original file.
 */
export async function prepareImage(file: File, spec: ImageInputSpec): Promise<string> {
  if (spec.accept.length && !spec.accept.includes(file.type)) {
    throw new DemoApiError("invalid_input", "Please choose a JPEG or PNG photo.");
  }
  if (file.size > spec.max_upload_bytes) {
    const mb = (spec.max_upload_bytes / 1_000_000).toFixed(0);
    throw new DemoApiError("invalid_input", `Please choose a photo under ${mb} MB.`);
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new DemoApiError("invalid_input", "That file doesn't look like a photo.");
    const canvas = document.createElement("canvas");
    canvas.width = spec.size;
    canvas.height = spec.size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new DemoApiError("server", "This browser can't resize images.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      spec.size,
      spec.size,
    );
    return canvas.toDataURL("image/jpeg", 0.92);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new DemoApiError("invalid_input", "That file couldn't be read as an image."));
    img.src = src;
  });
}
