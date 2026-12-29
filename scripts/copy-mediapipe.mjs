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
// The presenter model (pick whatever is at a point) only runs on this older version, kept beside it.
const touchFrom = join("node_modules", "mediapipe-touch", "wasm");
const touchTo = join(to, "touch");
mkdirSync(touchTo, { recursive: true });
for (const name of ["vision_wasm_internal.js", "vision_wasm_internal.wasm", "vision_wasm_nosimd_internal.js", "vision_wasm_nosimd_internal.wasm"]) {
  copyFileSync(join(touchFrom, name), join(touchTo, name));
}
