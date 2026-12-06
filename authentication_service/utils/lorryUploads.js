import cloudinary from "../cloudinary.js";

function uploadBuffer(buffer, options) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) return reject(error);
      if (!result) return reject(new Error("Cloudinary upload failed"));
      resolve(result);
    });
    stream.end(buffer);
  });
}

// Photos are public, like the existing vehicle photo.
export const uploadLorryPhoto = (file) =>
  uploadBuffer(file.buffer, {
    folder: "share-ride/lorry-photos",
    resource_type: "image",
    allowed_formats: ["jpg", "jpeg", "png", "webp"],
  });

// Documents are private: they can only be opened through a signed link (see signedDocumentUrl).
export const uploadLorryDocument = (file) =>
  uploadBuffer(file.buffer, {
    folder: "share-ride/lorry-documents",
    resource_type: "auto",
    type: "authenticated",
    allowed_formats: ["jpg", "jpeg", "png", "webp", "pdf"],
  });

// Removes uploaded files again (used when saving fails, so no orphan files are left behind).
// Takes the raw results from Cloudinary.
export async function destroyAssets(results = []) {
  const settled = await Promise.allSettled(
    results.map((r) =>
      cloudinary.uploader.destroy(r.public_id, {
        resource_type: r.resource_type || "image",
        type: r.type || "upload",
        invalidate: true,
      })
    )
  );
  settled.forEach((s, i) => {
    if (s.status === "rejected") {
      console.error("Lorry upload cleanup failed:", results[i].public_id, s.reason?.message);
    }
  });
}

// A link to a private document that stops working after a few minutes.
// For Developer 03 and 04: pass a document read with .select("+documents").
export function signedDocumentUrl(doc, ttlSeconds = 600) {
  return cloudinary.utils.private_download_url(doc.publicId, doc.format, {
    resource_type: doc.resourceType,
    type: "authenticated",
    expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
}