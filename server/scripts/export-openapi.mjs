import { mkdir, writeFile } from "node:fs/promises";
import { spec } from "../src/openapi.ts";

await mkdir("dist", { recursive: true });
const output = JSON.stringify(spec, null, 2) + "\n";
const operations = Object.values(spec.paths).reduce((n, path) => n + Object.keys(path).length, 0);
await writeFile("dist/openapi.json", output);
console.log("Exported " + operations + " operations to dist/openapi.json");
