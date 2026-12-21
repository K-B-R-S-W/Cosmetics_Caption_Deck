// The person cut-out model runs in the browser and needs its WebAssembly files served by the app.
// They are large, so they are copied from node_modules before dev and build instead of being committed.
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const from = join("node_modules", "@mediapipe", "tasks-vision", "wasm");
const to = join("public", "mediapipe");
mkdirSync(to, { recursive: true });
for (const name of ["vision_wasm_internal.js", "vision_wasm_internal.wasm", "vision_wasm_module_internal.js", "vision_wasm_module_internal.wasm"]) {
  copyFileSync(join(from, name), join(to, name));
}
