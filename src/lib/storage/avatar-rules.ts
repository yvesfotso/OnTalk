/**
 * Pure, environment-free rules for profile photos. Shared by the browser
 * (pre-upload checks) and the server (authoritative checks), and unit-tested.
 */

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
/** Images are cropped to a square of this many pixels before upload. */
export const AVATAR_DIMENSION = 512;

export const AVATAR_CONTENT_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type AvatarContentType = keyof typeof AVATAR_CONTENT_TYPES;

export function isAvatarContentType(value: string): value is AvatarContentType {
  return Object.hasOwn(AVATAR_CONTENT_TYPES, value);
}

const AVATAR_PREFIX = "avatars";

/** Folder that holds every avatar object belonging to one user. */
export function avatarPrefixFor(userId: string): string {
  return `${AVATAR_PREFIX}/${userId}/`;
}

/** A fresh, unguessable object key — new keys also bust any CDN/browser cache. */
export function buildAvatarKey(
  userId: string,
  contentType: AvatarContentType,
  id: string = crypto.randomUUID(),
): string {
  return `${avatarPrefixFor(userId)}${id}.${AVATAR_CONTENT_TYPES[contentType]}`;
}

const KEY_PATTERN = /^avatars\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i;

/**
 * True only for keys this app could have issued to `userId`. Guards against a
 * client submitting someone else's object (or an arbitrary path) as its avatar.
 */
export function isOwnAvatarKey(key: string, userId: string): boolean {
  return KEY_PATTERN.test(key) && key.startsWith(avatarPrefixFor(userId));
}

/** Whether a stored `avatar_url` value is an object key managed by this app. */
export function isManagedAvatarKey(value: string): boolean {
  return KEY_PATTERN.test(value);
}
