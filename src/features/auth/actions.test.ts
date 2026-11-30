import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signInWithPassword = vi.fn();
const createClient = vi.fn(async () => ({ auth: { signInWithPassword } }));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));

const { signInAction } = await import("@/features/auth/actions");

const credentials = { email: "ana@example.com", password: "secret123" };

describe("signInAction", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    signInWithPassword.mockReset();
    createClient.mockClear();
  });

  it("signs in with valid credentials", async () => {
    signInWithPassword.mockResolvedValueOnce({ error: null });

    await expect(signInAction(credentials)).resolves.toEqual({});
    expect(signInWithPassword).toHaveBeenCalledWith(credentials);
  });

  it("explains wrong credentials", async () => {
    signInWithPassword.mockResolvedValueOnce({
      error: { message: "Invalid login credentials" },
    });

    await expect(signInAction(credentials)).resolves.toEqual({
      error: "Your email or password is incorrect.",
    });
  });

  it("reports an outage instead of crashing when Supabase is not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");

    const result = await signInAction(credentials);

    expect(result.error).toMatch(/temporarily unavailable/i);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("reports an outage when Supabase cannot be reached", async () => {
    signInWithPassword.mockResolvedValueOnce({
      error: { name: "AuthRetryableFetchError", message: "fetch failed" },
    });

    const result = await signInAction(credentials);

    expect(result.error).toMatch(/temporarily unavailable/i);
  });
});
