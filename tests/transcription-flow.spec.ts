import { expect, test } from "@playwright/test";
import path from "node:path";

import { signInForTest } from "./helpers/auth";
import { appMessage } from "./helpers/ui";
import { PERSISTENCE_ID, setPersistenceFixture } from "./support/project-persistence-fixtures";

const PROJECT_ID = PERSISTENCE_ID;
const JOB_ID = "22222222-2222-4222-8222-222222222222";
const fixturePath = path.resolve(process.cwd(), "tests/fixtures/sample.mp4");

test.beforeEach(async ({ request }) => {
  await setPersistenceFixture(request, "empty");
});

test("resumed transcription shows waiting and retrying progress and can be cancelled", async ({ page }) => {
  let status = "waiting";
  await page.route(`**/api/transcription/projects/${PROJECT_ID}/latest-job`, (route) => route.fulfill({
    json: { job: { id: JOB_ID, status: "waiting" } },
  }));
  await page.route(`**/api/transcription/jobs/${JOB_ID}`, (route) => route.fulfill({
    json: { job: { id: JOB_ID, status, provider_attempt: 2 } },
  }));
  await page.route(`**/api/transcription/jobs/${JOB_ID}/cancel`, (route) => {
    status = "cancelled";
    return route.fulfill({ json: { job: { id: JOB_ID, status } } });
  });
  await signInForTest(page, `/editor?project=${PROJECT_ID}`);
  await expect(appMessage(page, "Waiting for a transcription slot. Your job will start automatically.", /Waiting for a transcription slot/)).toBeVisible();
  status = "retrying";
  await expect(appMessage(page, "Transcription is taking another attempt (2). Please keep this page open.", /Transcription is taking another attempt/)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Cancel transcription", exact: true }).click();
  await expect(appMessage(page, "Transcription cancelled. You can start a new job.", /Transcription cancelled/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel transcription", exact: true })).toHaveCount(0);
});

for (const [code, message] of [
  ["VIDEO_TOO_LONG", "Choose a video no longer than 4 minutes."],
  ["VIDEO_TOO_LARGE", "Choose a video no larger than 150 MB."],
] as const) {
  test(`resumed transcription presents ${code} and the existing retry action`, async ({ page }) => {
    await page.route(`**/api/transcription/projects/${PROJECT_ID}/latest-job`, (route) => route.fulfill({
      json: { job: { id: JOB_ID, status: "failed", error_code: code, retryAvailable: true } },
    }));
    await signInForTest(page, `/editor?project=${PROJECT_ID}`);
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  });
}

test("Transcribe decodes stereo audio to 16 kHz mono WAV and completes through mocked routes", async ({
  page,
}) => {
  let uploadedWav: Buffer | null = null;
  let statusPolls = 0;

  await page.route(`**/api/transcription/projects/${PROJECT_ID}/latest-job`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"job":null}' })
  );
  await page.route("**/api/transcription/reservations", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        jobId: JOB_ID,
        projectId: PROJECT_ID,
        bucket: "transcription-audio",
        objectPath: `test-user/${PROJECT_ID}/${JOB_ID}/audio`,
        uploadToken: "test-signed-upload-token",
        replayed: false,
      }),
    })
  );
  await page.route("**/storage/v1/object/upload/sign/**", async (route) => {
    uploadedWav = route.request().postDataBuffer();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ Key: "accepted" }),
    });
  });
  await page.route(`**/api/transcription/jobs/${JOB_ID}/finalize`, (route) =>
    route.fulfill({
      status: 202,
      contentType: "application/json",
      body: '{"status":"processing"}',
    })
  );
  await page.route(`**/api/transcription/jobs/${JOB_ID}`, (route) => {
    statusPolls += 1;
    const job = statusPolls === 1
      ? { id: JOB_ID, status: "processing" }
      : {
          id: JOB_ID,
          status: "completed",
          result_document: {
            version: 1,
            captions: [{ s: 0.25, e: 1.75, t: "Mocked transcription" }],
          },
          retryAvailable: false,
        };
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ job }),
    });
  });

  const editorUrl = `/editor?project=${PROJECT_ID}`;
  await signInForTest(page, editorUrl);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles(fixturePath);
  await expect(page.getByRole("button", { name: "Transcribe Video" })).toBeEnabled();

  await page.getByRole("button", { name: "Transcribe Video" }).click();
  await expect(appMessage(
    page,
    "Transcription complete. This is a draft, so please review and correct the captions before exporting.",
    /Captions ready/,
  )).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".cd-caption-input")).toHaveValue("Mocked transcription");
  expect(statusPolls).toBe(2);

  expect(uploadedWav).not.toBeNull();
  const uploadBody = uploadedWav as unknown as Buffer;
  const riffOffset = uploadBody.indexOf(Buffer.from("RIFF"));
  expect(riffOffset).toBeGreaterThanOrEqual(0);
  const dataBytes = uploadBody.readUInt32LE(riffOffset + 40);
  const wav = uploadBody.subarray(riffOffset, riffOffset + 44 + dataBytes);
  expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
  expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
  expect(wav.readUInt16LE(20)).toBe(1);
  expect(wav.readUInt16LE(22)).toBe(1);
  expect(wav.readUInt32LE(24)).toBe(16_000);
  expect(wav.readUInt16LE(34)).toBe(16);
  expect(wav.toString("ascii", 36, 40)).toBe("data");
  expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
  // The decoded stereo AAC fixture yields 293,894 mono samples at 16 kHz,
  // encoded as signed 16-bit PCM (the decoder includes its final six frames).
  expect(wav.length - 44).toBe(587_788);
});
