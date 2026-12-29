import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { TEST_AUTH_EMAIL, TEST_AUTH_PASSWORD } from "./helpers/auth";
import { NEW_UI, appMessage } from "./helpers/ui";

type CspViolation = {
  route: string;
  directive: string;
  blockedUri: string;
  sourceFile: string;
};

type CspConsoleMessage = {
  route: string;
  text: string;
};

const REPORT_ONLY_UPGRADE_NOTICE =
  "The Content Security Policy directive 'upgrade-insecure-requests' is ignored when delivered in a report-only policy.";
const ENFORCED_HEADER = "content-security-policy";
const REPORT_ONLY_HEADER = "content-security-policy-report-only";

declare global {
  interface Window {
    __captionDeckCspViolations: Array<{
      directive: string;
      blockedUri: string;
      sourceFile: string;
    }>;
  }
}

function fixturePath(): string {
  const file = path.resolve(process.cwd(), "tests/fixtures/sample.mp4");
  if (!fs.existsSync(file)) {
    throw new Error(`Required CSP fixture is missing: ${file}`);
  }
  return file;
}

function withoutQuery(value: string): string {
  if (!value) return "(none)";
  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return value.replace(/([?&][^\s'"<>]*)/g, "");
  }
}

function sanitizeConsoleMessage(message: string): string {
  return message.replace(/https?:\/\/[^\s'"<>]+/g, (candidate) =>
    withoutQuery(candidate),
  );
}

function nonceFrom(policy: string): string {
  const match = policy.match(/'nonce-([^']+)'/);
  if (!match) throw new Error("CSP nonce source was missing");
  return match[1];
}

async function installViolationListener(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__captionDeckCspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__captionDeckCspViolations.push({
        directive: event.effectiveDirective || event.violatedDirective,
        blockedUri: event.blockedURI,
        sourceFile: event.sourceFile,
      });
    });
  });
}

async function drainViolations(
  page: Page,
  route: string,
  violations: CspViolation[],
): Promise<void> {
  await page.waitForTimeout(250);
  const observed = await page.evaluate(() => {
    const current = [...window.__captionDeckCspViolations];
    window.__captionDeckCspViolations.length = 0;
    return current;
  });

  violations.push(
    ...observed.map((violation) => ({
      route,
      directive: violation.directive || "(unknown)",
      blockedUri: withoutQuery(violation.blockedUri),
      sourceFile: withoutQuery(violation.sourceFile),
    })),
  );
}

function failureReport(
  violations: CspViolation[],
  consoleMessages: CspConsoleMessage[],
): string {
  const eventLines = violations.map(
    ({ route, directive, blockedUri, sourceFile }) =>
      `- route=${route} directive=${directive} blocked=${blockedUri} source=${sourceFile}`,
  );
  const consoleLines = consoleMessages.map(
    ({ route, text }) => `- route=${route} ${text}`,
  );

  return [
    "Production CSP violations were observed.",
    "SecurityPolicyViolation events:",
    ...(eventLines.length > 0 ? eventLines : ["- (none captured)"]),
    "CSP console messages:",
    ...(consoleLines.length > 0 ? consoleLines : ["- (none captured)"]),
  ].join("\n");
}

test("enforced production policy has no violations across core routes, 404, login error, and editor export", async ({
  page,
}) => {
  const violations: CspViolation[] = [];
  const consoleMessages: CspConsoleMessage[] = [];
  let currentRoute = "(before navigation)";

  await installViolationListener(page);
  page.on("console", (message) => {
    const text = message.text();
    if (
      text !== REPORT_ONLY_UPGRADE_NOTICE &&
      /content security policy|\[report only\]/i.test(text)
    ) {
      consoleMessages.push({
        route: currentRoute,
        text: sanitizeConsoleMessage(text),
      });
    }
  });

  for (const route of [
    "/",
    "/login",
    "/missing-csp-probe",
    "/dev/login-states",
    "/dev/editor-states",
    "/dev/modal-probe",
    "/dev/error-probe",
    "/dev/template-readability",
    "/dev/font-review",
  ] as const) {
    currentRoute = route;
    const response = await page.goto(route);
    expect(response).not.toBeNull();
    expect(response!.status()).toBe(
      route === "/missing-csp-probe" || route.startsWith("/dev/") ? 404 : 200,
    );
    await expect(page.locator("body")).toBeVisible();

    const headers = response!.headers();
    const policy = headers[ENFORCED_HEADER];
    expect(policy).toBeTruthy();
    expect(headers[REPORT_ONLY_HEADER]).toBeUndefined();

    if (route === "/") {
      const themeNonce = await page.locator("script").evaluateAll((scripts) => {
        const themeScript = scripts.find((script) =>
          script.textContent?.includes("captiondeck-theme"),
        ) as HTMLScriptElement | undefined;
        return themeScript?.nonce;
      });
      expect(themeNonce).toBe(nonceFrom(policy));
    }

    if (route === "/login") {
      await page.getByRole("button", { name: "Sign In" }).click();
      await expect(page.locator(".cd-login-error-summary")).toContainText(
        "Check the highlighted fields.",
      );
      await page.getByLabel("Email address").fill("unknown@captiondeck.test");
      await page
        .getByLabel("Password", { exact: true })
        .fill("not-a-real-password");
      await page.getByRole("button", { name: "Sign In" }).click();
      await expect(
        page.getByText(
          "Sign-in failed. Check your email and password, then try again.",
        ),
      ).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/login");

      await page.getByLabel("Email address").fill(TEST_AUTH_EMAIL);
      await page
        .getByLabel("Password", { exact: true })
        .fill(TEST_AUTH_PASSWORD);
      await page.getByRole("button", { name: "Sign In" }).click();
      await expect(page).toHaveURL(/\/projects$/);
    }

    await drainViolations(page, route, violations);
  }

  currentRoute = "/editor";
  await page.goto("/editor");
  await expect(page.locator(".cd-editor-root")).toBeVisible();
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');

  await page.locator("input.cd-hidden-file-input").setInputFiles({
    name: "unsupported.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("unsupported"),
  });
  await expect(
    page.locator('[data-editor-state="video-unsupported"]'),
  ).toBeVisible();

  const exportButton = page.getByRole("button", { name: "Export MP4" });
  await page.locator("input.cd-hidden-file-input").setInputFiles(fixturePath());
  await expect(exportButton).toBeEnabled();
  // The new editor has a timeline in place of the slider.
  if (!NEW_UI) await expect(page.locator(".cd-scrubber-slider")).toHaveAttribute(
    "max",
    /[2-9]|\d{2,}/,
  );

  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Pause" }).click();
  if (!NEW_UI) await page.locator(".cd-scrubber-slider").evaluate((element) => {
    const input = element as HTMLInputElement;
    input.value = "1";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

  if (NEW_UI) {
    // Basic is what people see first; Advanced has the rest. Visit every panel in both.
    const rail = page.getByRole("navigation", { name: "Editor tools" });
    const mode = page.getByRole("group", { name: "Editor mode" });
    await mode.getByRole("button", { name: "Basic", exact: true }).click();
    await rail.getByRole("button", { name: "Style", exact: true }).click();
    await page.getByRole("button", { name: /^All styles/ }).click();
    for (const tool of ["Customize", "Correct"])
      await rail.getByRole("button", { name: tool, exact: true }).click();
    await mode.getByRole("button", { name: "Advanced", exact: true }).click();
    for (const tool of ["Captions", "Style", "Animation"])
      await rail.getByRole("button", { name: tool, exact: true }).click();
  } else {
    for (const tab of [
      "Styles",
      "Display",
      "Transitions",
      "Position",
      "Captions",
    ]) {
      await page.getByRole("tab", { name: tab }).click();
    }
  }

  await page.getByRole("button", { name: "Account menu" }).click();
  const themeControl = page.getByRole("radiogroup", {
    name: "Interface theme selection",
  });
  await themeControl.getByText("Dark", { exact: true }).click();
  await themeControl.getByText("System", { exact: true }).click();

  // ModalDialog is not mounted in the current shell. Exercise the platform
  // dialog lifecycle without adding test-only product UI.
  await page.evaluate(() => {
    const dialog = document.createElement("dialog");
    dialog.textContent = "CSP dialog lifecycle probe";
    document.body.append(dialog);
    dialog.showModal();
    dialog.close();
    dialog.remove();
  });

  const downloadPromise = page.waitForEvent("download", { timeout: 90000 });
  await exportButton.click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const download = await downloadPromise;
  await download.delete();
  await expect(appMessage(page, "Export finished", /Video exported/)).toBeVisible();

  await drainViolations(page, "/editor", violations);

  if (violations.length > 0 || consoleMessages.length > 0) {
    throw new Error(failureReport(violations, consoleMessages));
  }
});
