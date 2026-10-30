import { expect, it } from "vitest";
import { productionTestEnvironment } from "./test-server-environment.mjs";

it("uses the exact offline Auth endpoint in the isolated production runner", () => {
  const input: NodeJS.ProcessEnv = { NODE_ENV: "development" };
  expect(productionTestEnvironment(input).NEXT_PUBLIC_SUPABASE_URL).toBe("http://127.0.0.1:54329");
});
