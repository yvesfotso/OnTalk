"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  AVATAR_MAX_BYTES,
  buildAvatarKey,
  isAvatarContentType,
  isOwnAvatarKey,
} from "@/lib/storage/avatar-rules";
import {
  createAvatarUploadUrl,
  deleteUserAvatars,
  headObject,
  isStorageConfigured,
} from "@/lib/storage/s3";
import { createClient } from "@/lib/supabase/server";

type Result<T = object> = ({ error: string } & Partial<T>) | ({ error?: undefined } & T);

const uploadRequestSchema = z.object({
  contentType: z.string().refine(isAvatarContentType, "Use a JPG, PNG, or WebP image."),
  size: z
    .number()
    .int()
    .positive()
    .max(AVATAR_MAX_BYTES, "That image is larger than 2 MB."),
});

const NOT_CONFIGURED = "Photo uploads aren't available yet.";
const SESSION_EXPIRED = "Your session expired. Please sign in again.";

async function currentUserId() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

/** Step 1: hand the browser a short-lived URL it can PUT the image to. */
export async function requestAvatarUploadAction(
  input: unknown,
): Promise<Result<{ uploadUrl: string; key: string }>> {
  if (!isStorageConfigured()) return { error: NOT_CONFIGURED };

  const parsed = uploadRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid image." };
  }

  const { userId } = await currentUserId();
  if (!userId) return { error: SESSION_EXPIRED };

  const contentType = parsed.data.contentType;
  if (!isAvatarContentType(contentType)) return { error: "Invalid image." };

  try {
    const key = buildAvatarKey(userId, contentType);
    const uploadUrl = await createAvatarUploadUrl(key, contentType, parsed.data.size);
    return { uploadUrl, key };
  } catch (error) {
    console.error("[avatar] presign", error);
    return { error: "We couldn't start the upload. Please try again." };
  }
}

/**
 * Step 2: after the browser's PUT succeeds, verify the object really exists,
 * belongs to this user, and is within limits — then point the profile at it
 * and clean up any previous photo.
 */
export async function saveAvatarAction(input: unknown): Promise<Result> {
  if (!isStorageConfigured()) return { error: NOT_CONFIGURED };

  const parsed = z.object({ key: z.string().max(200) }).safeParse(input);
  if (!parsed.success) return { error: "Invalid upload." };

  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: SESSION_EXPIRED };

  const { key } = parsed.data;
  if (!isOwnAvatarKey(key, userId)) return { error: "Invalid upload." };

  try {
    const object = await headObject(key);
    if (!object) return { error: "We couldn't find the uploaded photo. Please try again." };

    if (
      object.size > AVATAR_MAX_BYTES ||
      !object.contentType ||
      !isAvatarContentType(object.contentType)
    ) {
      await deleteUserAvatars(userId);
      return { error: "That image couldn't be used. Please choose another." };
    }
  } catch (error) {
    console.error("[avatar] verify", error);
    return { error: "We couldn't save your photo. Please try again." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ avatar_url: key })
    .eq("id", userId);

  if (error) {
    console.error("[avatar] profile update", error.message);
    return { error: "We couldn't save your photo. Please try again." };
  }

  // Best effort: an orphaned old photo is harmless, so don't fail the save.
  await deleteUserAvatars(userId, key).catch((cleanupError) =>
    console.error("[avatar] cleanup", cleanupError),
  );

  revalidatePath("/app", "layout");
  return {};
}

export async function removeAvatarAction(): Promise<Result> {
  const { supabase, userId } = await currentUserId();
  if (!userId) return { error: SESSION_EXPIRED };

  const { error } = await supabase
    .from("profiles")
    .update({ avatar_url: null })
    .eq("id", userId);

  if (error) {
    console.error("[avatar] remove", error.message);
    return { error: "We couldn't remove your photo. Please try again." };
  }

  if (isStorageConfigured()) {
    await deleteUserAvatars(userId).catch((cleanupError) =>
      console.error("[avatar] cleanup", cleanupError),
    );
  }

  revalidatePath("/app", "layout");
  return {};
}
