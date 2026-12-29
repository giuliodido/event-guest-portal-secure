import sharp from "sharp";

const MAX_PIXELS = 40_000_000;
const MAX_SIDE = 2560;

/** Detects the image type from magic bytes, or returns null. */
export function sniffImageType(buffer) {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}

/** Validates and re-encodes an upload, dropping EXIF data and appended payloads. */
export async function sanitizeImage(buffer, declaredType) {
  if (sniffImageType(buffer) !== declaredType) return null;
  try {
    return await sharp(buffer, { limitInputPixels: MAX_PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    return null;
  }
}

/** Converts an image to JPEG. */
export function toJpeg(buffer) {
  return sharp(buffer, { limitInputPixels: MAX_PIXELS }).jpeg({ quality: 90 }).toBuffer();
}
