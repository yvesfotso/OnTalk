import { cn } from "@/lib/utils/cn";

interface AvatarProps {
  name: string;
  src?: string | null;
  className?: string;
  /** Classes for the initial-letter fallback (colors, font size). */
  fallbackClassName?: string;
}

/**
 * A learner's photo, or the first letter of their name when there is none.
 * Purely decorative — the name is always rendered as text nearby.
 */
export function Avatar({ name, src, className, fallbackClassName }: AvatarProps) {
  const base = "shrink-0 rounded-full";

  if (src) {
    return (
      // Avatars come from a user-configured bucket/CDN host, so next/image's
      // static remotePatterns can't know the origin ahead of time.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        aria-hidden
        decoding="async"
        className={cn(base, "bg-subtle object-cover", className)}
      />
    );
  }

  return (
    <span
      aria-hidden
      className={cn(
        base,
        "grid place-items-center bg-primary font-semibold text-primary-foreground",
        className,
        fallbackClassName,
      )}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
