import { AppError, toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"

const BUCKET = "docuflow-images"
const LINK_SECONDS = 3600
const MAX_INPUT_BYTES = 10 * 1024 * 1024
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"]

/** Redraws the picture at the size it's shown. That proves it is one, and drops hidden data such as where a photo was taken. */
async function redraw(file: File, square: boolean): Promise<{ data: ArrayBuffer; type: string; extension: string }> {
  if (!IMAGE_TYPES.includes(file.type)) throw new AppError("Choose a PNG, JPG, or WebP image.", "wrong_type")
  if (file.size > MAX_INPUT_BYTES) throw new AppError("Choose an image smaller than 10 MB.", "too_large")
  let picture: ImageBitmap
  try {
    picture = await createImageBitmap(file)
  } catch {
    throw new AppError("This image can't be read. Try another one.", "wrong_type")
  }
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d")!
  if (square) {
    const side = Math.min(picture.width, picture.height)
    canvas.width = canvas.height = Math.min(256, side)
    context.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height)
  } else {
    const scale = Math.min(1, 512 / Math.max(picture.width, picture.height))
    canvas.width = Math.max(1, Math.round(picture.width * scale))
    canvas.height = Math.max(1, Math.round(picture.height * scale))
    context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  }
  picture.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, square ? "image/jpeg" : "image/png", 0.9))
  if (!blob) throw new AppError("This image can't be read. Try another one.", "wrong_type")
  return { data: await blob.arrayBuffer(), type: blob.type, extension: blob.type === "image/jpeg" ? "jpg" : "png" }
}

/** Uploads a picture and returns its path. It's only used once the path is saved. */
export async function uploadImage(folder: "organization" | "user", ownerId: string, file: File): Promise<string> {
  const { data, type, extension } = await redraw(file, folder === "user")
  const path = `${folder}/${ownerId}/${crypto.randomUUID()}.${extension}`
  const { error } = await getSupabase().storage.from(BUCKET).upload(path, data, { contentType: type, cacheControl: "3600" })
  if (error) throw toAppError(error)
  return path
}

export async function removeImage(path: string) {
  const { error } = await getSupabase().storage.from(BUCKET).remove([path])
  if (error) throw toAppError(error)
}

export async function imageLink(path: string): Promise<string> {
  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS)
  if (error) throw toAppError(error)
  return data.signedUrl
}
