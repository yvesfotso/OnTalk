import { describe, expect, it } from "vitest";

import {
  avatarPrefixFor,
  buildAvatarKey,
  isAvatarContentType,
  isManagedAvatarKey,
  isOwnAvatarKey,
} from "@/lib/storage/avatar-rules";

const USER = "0f8fad5b-d9cb-469f-a165-70867728950e";
const OTHER = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const FILE_ID = "16fd2706-8baf-433b-82eb-8c7fada847da";

describe("avatar rules", () => {
  it("accepts only JPG, PNG and WebP", () => {
    expect(isAvatarContentType("image/jpeg")).toBe(true);
    expect(isAvatarContentType("image/png")).toBe(true);
    expect(isAvatarContentType("image/webp")).toBe(true);
    expect(isAvatarContentType("image/svg+xml")).toBe(false);
    expect(isAvatarContentType("text/html")).toBe(false);
    expect(isAvatarContentType("toString")).toBe(false);
  });

  it("builds keys inside the user's folder with the right extension", () => {
    expect(buildAvatarKey(USER, "image/webp", FILE_ID)).toBe(
      `avatars/${USER}/${FILE_ID}.webp`,
    );
    expect(buildAvatarKey(USER, "image/jpeg", FILE_ID)).toMatch(/\.jpg$/);
    expect(buildAvatarKey(USER, "image/png").startsWith(avatarPrefixFor(USER))).toBe(true);
  });

  it("only treats the user's own issued keys as theirs", () => {
    const key = buildAvatarKey(USER, "image/webp", FILE_ID);

    expect(isOwnAvatarKey(key, USER)).toBe(true);
    expect(isOwnAvatarKey(key, OTHER)).toBe(false);
    expect(isOwnAvatarKey(`avatars/${USER}/../${OTHER}/${FILE_ID}.webp`, USER)).toBe(false);
    expect(isOwnAvatarKey(`avatars/${USER}/${FILE_ID}.html`, USER)).toBe(false);
    expect(isOwnAvatarKey(`other/${USER}/${FILE_ID}.webp`, USER)).toBe(false);
  });

  it("recognizes managed keys but not external URLs", () => {
    expect(isManagedAvatarKey(buildAvatarKey(USER, "image/png", FILE_ID))).toBe(true);
    expect(isManagedAvatarKey("https://example.com/me.png")).toBe(false);
    expect(isManagedAvatarKey("")).toBe(false);
  });
});
