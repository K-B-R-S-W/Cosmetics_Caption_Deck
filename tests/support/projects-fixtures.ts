import type { APIRequestContext } from "@playwright/test";
export const PROJECT_FIXTURE_ID = "11111111-1111-4111-8111-000000000001";
export const PROJECT_FIXTURE_TITLE =
  "A long English project title for the weekly media production campaign and review";
export async function setProjectsFixture(
  request: APIRequestContext,
  mode = "populated",
) {
  const response = await request.post(
    mode.startsWith("duplicate-")
      ? "http://127.0.0.1:54329/__test/duplicate"
      : "http://127.0.0.1:54329/__test/projects",
    { data: { mode } },
  );
  if (!response.ok()) throw new Error("Local project fixture setup failed");
}
