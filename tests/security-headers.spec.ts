import { expect, test } from "@playwright/test";
import { signInForTest } from "./helpers/auth";

const REPORT_ONLY_HEADER = "content-security-policy-report-only";
const ENFORCED_HEADER = "content-security-policy";

function nonceFrom(policy: string): string {
  const match = policy.match(/'nonce-([^']+)'/);
  if (!match) throw new Error("CSP nonce source was missing");
  return match[1];
}

test("development serves report-only CSP, a matching theme nonce, and security headers", async ({
  page,
}) => {
  const response = await page.goto("http://localhost:3000/");
  expect(response).not.toBeNull();

  const headers = response!.headers();
  const policy = headers[REPORT_ONLY_HEADER];
  expect(policy).toBeTruthy();
  expect(headers[ENFORCED_HEADER]).toBeUndefined();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["permissions-policy"]).toBe(
    "camera=(), microphone=(), geolocation=()",
  );

  const policyNonce = nonceFrom(policy);
  const themeNonce = await page.locator("script").evaluateAll((scripts) => {
    const themeScript = scripts.find((script) =>
      script.textContent?.includes("captiondeck-theme"),
    ) as HTMLScriptElement | undefined;
    return themeScript?.nonce;
  });

  expect(themeNonce).toBe(policyNonce);
  await expect(
    page.getByRole("heading", { name: "Cosmetics.lk CaptionDeck" }),
  ).toBeVisible();
});

test("uses a fresh CSP nonce for each document request", async ({
  request,
}) => {
  const first = await request.get("http://localhost:3000/");
  const second = await request.get("http://localhost:3000/");
  const firstPolicy = first.headers()[REPORT_ONLY_HEADER];
  const secondPolicy = second.headers()[REPORT_ONLY_HEADER];

  expect(firstPolicy).toBeTruthy();
  expect(secondPolicy).toBeTruthy();
  expect(nonceFrom(firstPolicy)).not.toBe(nonceFrom(secondPolicy));
});

test("editor controls do not emit the replaced inline style attributes", async ({
  page,
}) => {
  await signInForTest(page);
  await page.goto("http://localhost:3000/editor");

  await expect(page.locator(".cd-editor-root")).toBeVisible();
  await expect(page.locator(".cd-scrubber-slider")).not.toHaveAttribute(
    "style",
    /.+/,
  );
  await expect(page.locator(".cd-editor-video-source")).not.toHaveAttribute(
    "style",
    /.+/,
  );
});
