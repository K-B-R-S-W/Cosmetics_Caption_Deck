const FALLBACK_REDIRECT = "/projects";

export function sanitizeRedirectTarget(
  value: string | null | undefined,
): string {
  if (!value) return FALLBACK_REDIRECT;

  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return FALLBACK_REDIRECT;
  }

  if (
    !decoded.startsWith("/") ||
    decoded.startsWith("//") ||
    decoded.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(decoded)
  ) {
    return FALLBACK_REDIRECT;
  }

  const parsed = new URL(decoded, "https://captiondeck.invalid");
  if (parsed.origin !== "https://captiondeck.invalid") return FALLBACK_REDIRECT;
  if (
    parsed.pathname === "/login" ||
    parsed.pathname.startsWith("/login/") ||
    parsed.pathname === "/forgot-password" ||
    parsed.pathname.startsWith("/forgot-password/") ||
    parsed.pathname === "/auth" ||
    parsed.pathname.startsWith("/auth/")
  ) {
    return FALLBACK_REDIRECT;
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
