// Checks that a file really is what its declared type says (JPEG, PNG, WebP or PDF).
export function matchesSignature(file) {
  const b = file?.buffer;
  if (!b || b.length < 12) return false;

  switch (file.mimetype) {
    case "image/jpeg":
      return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/png":
      return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "image/webp":
      return b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
    case "application/pdf":
      return b.toString("ascii", 0, 5) === "%PDF-";
    default:
      return false;
  }
}