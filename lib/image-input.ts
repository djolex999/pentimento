// Shared validation for base64 images that arrive in API route bodies.
// shortcut: ~15MB decoded per image; raise when larger inputs are needed.
export const MAX_IMAGE_B64 = 20 * 1024 * 1024;

export type ImageInput = { mime: string; data: string };

export function isImageInput(value: unknown): value is ImageInput {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { mime?: unknown }).mime === "string" &&
    typeof (value as { data?: unknown }).data === "string" &&
    (value as { data: string }).data.length <= MAX_IMAGE_B64
  );
}
