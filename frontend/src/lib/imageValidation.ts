export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES_PER_DONATION = 5;

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return `${file.name}: Only JPEG, PNG, and WebP images are allowed.`;
  }
  if (file.size < 1 || file.size > MAX_IMAGE_BYTES) {
    return `${file.name}: File size must be between 1 byte and 5 MB.`;
  }
  return null;
}
