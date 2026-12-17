import { expect, type APIRequestContext, type Page } from "@playwright/test";
import {
  createProjectDocument,
  fromTranscriptionResult,
} from "../../lib/captions/document";
import { signInForTest } from "../helpers/auth";
export const PERSISTENCE_ID = "11111111-1111-4111-8111-000000000001";
export const PERSISTENCE_EDITOR = `/editor?project=${PERSISTENCE_ID}`;
export function persistenceDocument(text = "Saved caption from fixture.") {
  let sequence = 0;
  return createProjectDocument({
    cues: fromTranscriptionResult(
      [{ s: 0, e: 2, t: text }],
      () => `saved-${++sequence}`,
    ),
  });
}
export async function setPersistenceFixture(
  request: APIRequestContext,
  mode = "empty",
) {
  const document =
    mode === "unsupported"
      ? { version: 19 }
      : mode === "invalid"
        ? { version: 17, cues: false }
        : mode === "empty"
          ? {}
          : persistenceDocument();
  const response = await request.post(
    "http://127.0.0.1:54329/__test/persistence",
    {
      data: {
        mode,
        document,
        documentSchemaVersion:
          mode === "empty" ? null : mode === "unsupported" ? 19 : 17,
      },
    },
  );
  if (!response.ok()) throw new Error("Local persistence fixture setup failed");
}
export async function openPersistenceProject(page: Page, job: unknown = null) {
  await page.route("**/api/transcription/projects/*/latest-job", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ job }),
    }),
  );
  await signInForTest(page, PERSISTENCE_EDITOR);
  await expect(
    page.locator('.cd-editor-root[data-font-status="loaded"]'),
  ).toBeVisible();
}
export const documentPattern = "**/api/projects/*/document";

// Completed job replay stays isolated to the mocked latest-job endpoint.
export const persistenceCompletedJob = {
  id: "22222222-2222-4222-8222-000000000001",
  status: "completed",
  retryAvailable: false,
  result_document: {
    version: 1,
    captions: [
      {
        s: 0,
        e: 2,
        t: "Replacement from completed transcription",
        timingSource: "estimated",
        words: [
          { text: "Replacement", start: 0, end: 0.5 },
          { text: "from", start: 0.5, end: 0.8 },
          { text: "completed", start: 0.8, end: 1.4 },
          { text: "transcription", start: 1.4, end: 2 },
        ],
      },
    ],
  },
};
