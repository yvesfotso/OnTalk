"use client";

import { Camera, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/ui/states";
import {
  removeAvatarAction,
  requestAvatarUploadAction,
  saveAvatarAction,
} from "@/features/profile/avatar-actions";
import {
  AVATAR_DIMENSION,
  AVATAR_MAX_BYTES,
  isAvatarContentType,
} from "@/lib/storage/avatar-rules";

interface AvatarUploaderProps {
  name: string;
  avatarUrl: string | null;
  /** False when object storage isn't configured on the server. */
  enabled: boolean;
}

/** Source images above this are rejected before we even try to decode them. */
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

export function AvatarUploader({ name, avatarUrl, enabled }: AvatarUploaderProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "uploading" | "removing">("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isRefreshing, startTransition] = useTransition();

  const busy = status !== "idle" || isRefreshing;
  const shown = preview ?? avatarUrl;

  async function handleFile(file: File) {
    setError(null);
    setNotice(null);

    if (!isAvatarContentType(file.type)) {
      setError("Use a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setError("That image is too large. Please pick one under 15 MB.");
      return;
    }

    setStatus("uploading");
    try {
      const image = await squareThumbnail(file);
      if (image.size > AVATAR_MAX_BYTES) {
        throw new UserFacingError("That image is too detailed to use. Please choose another.");
      }

      const ticket = await requestAvatarUploadAction({
        contentType: image.type,
        size: image.size,
      });
      if (ticket.error || !ticket.uploadUrl || !ticket.key) {
        throw new UserFacingError(ticket.error ?? "We couldn't start the upload.");
      }

      const upload = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": image.type },
        body: image,
      }).catch(() => null);
      if (!upload?.ok) {
        throw new UserFacingError("The upload didn't go through. Please try again.");
      }

      const saved = await saveAvatarAction({ key: ticket.key });
      if (saved.error) throw new UserFacingError(saved.error);

      setPreview(URL.createObjectURL(image));
      setNotice("Photo updated.");
      startTransition(() => router.refresh());
    } catch (caught) {
      setError(
        caught instanceof UserFacingError
          ? caught.message
          : "We couldn't process that image. Please try another.",
      );
    } finally {
      setStatus("idle");
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove() {
    setError(null);
    setNotice(null);
    setStatus("removing");

    const result = await removeAvatarAction();
    setStatus("idle");

    if (result.error) {
      setError(result.error);
      return;
    }

    setPreview(null);
    setNotice("Photo removed.");
    startTransition(() => router.refresh());
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="relative">
        <Avatar
          name={name}
          src={shown}
          className="size-16"
          fallbackClassName="text-xl"
        />
        {status === "uploading" && (
          <span className="absolute inset-0 grid place-items-center rounded-full bg-dark/50 text-[10px] font-semibold text-dark-foreground">
            Uploading
          </span>
        )}
      </div>

      {enabled ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              id="avatar-input"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              loading={status === "uploading"}
              loadingText="Uploading…"
              onClick={() => inputRef.current?.click()}
            >
              <Camera className="size-4" aria-hidden />
              {avatarUrl ? "Change photo" : "Upload photo"}
            </Button>
            {avatarUrl && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                loading={status === "removing"}
                loadingText="Removing…"
                onClick={handleRemove}
              >
                <Trash2 className="size-4" aria-hidden />
                Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-faint-foreground">
            JPG, PNG, or WebP. We crop it to a square.
          </p>
        </div>
      ) : (
        <p className="text-xs text-faint-foreground">
          Profile photos aren&apos;t available yet.
        </p>
      )}

      {(error || notice) && (
        <div className="basis-full" aria-live="polite">
          {error && <InlineAlert>{error}</InlineAlert>}
          {notice && <InlineAlert tone="success">{notice}</InlineAlert>}
        </div>
      )}
    </div>
  );
}

class UserFacingError extends Error {}

/**
 * Center-crops the image to a square and scales it down to AVATAR_DIMENSION,
 * re-encoding as WebP (or JPEG where WebP encoding is unsupported). This keeps
 * uploads small and strips EXIF metadata such as GPS location.
 */
async function squareThumbnail(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const target = Math.min(side, AVATAR_DIMENSION);

    const canvas = document.createElement("canvas");
    canvas.width = target;
    canvas.height = target;

    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unsupported");

    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      target,
      target,
    );

    const webp = await toBlob(canvas, "image/webp");
    if (webp?.type === "image/webp") return webp;

    const jpeg = await toBlob(canvas, "image/jpeg");
    if (!jpeg) throw new Error("Encoding failed");
    return jpeg;
  } finally {
    bitmap.close();
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, 0.88));
}
