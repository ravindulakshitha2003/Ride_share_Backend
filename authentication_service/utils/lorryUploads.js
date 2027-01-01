import cloudinary from "../cloudinary.js";

// Uploads the lorry photo to the same folder as other vehicle photos.
export function uploadLorryPhoto(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "share-ride/vehicle-photos",
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
      },
      (error, result) => {
        if (error) return reject(error);
        if (!result) return reject(new Error("Cloudinary upload failed"));
        resolve(result);
      }
    );

    stream.end(buffer);
  });
}

// Removes the photo again, so a failed save leaves no orphan file.
export async function destroyLorryPhoto(publicId) {
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    console.error("Lorry photo cleanup failed:", error.message);
  }
}
// Provide the existing vehicle details controller a time-limited private download URL.
export function signedDocumentUrl(document, ttlSeconds) {
  return cloudinary.utils.private_download_url(document.publicId, document.format, {
    resource_type: document.resourceType || "image",
    type: "authenticated",
    expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
}
