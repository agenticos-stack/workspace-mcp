import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createDemoWorkspaceMcpOperations, DEMO_AUTH_INFO } from "../dist/demo.js";
import { handleWorkspaceMcp } from "../dist/server.js";

const root = resolve(new URL("..", import.meta.url).pathname);
const readme = readFileSync(resolve(root, "README.md"), "utf8");

const blockMatch = readme.match(
  /<!-- BEGIN TOOL TABLE -->([\s\S]*?)<!-- END TOOL TABLE -->/,
);
if (!blockMatch) {
  throw new Error("README.md is missing BEGIN/END TOOL TABLE markers");
}

const readmeTools = Array.from(
  blockMatch[1].matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|/gm),
  (m) => m[1],
).sort();

const req = new Request("https://mcp.example.test/mcp/workspace", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
});

const res = await handleWorkspaceMcp(req, DEMO_AUTH_INFO, createDemoWorkspaceMcpOperations());
if (res.status !== 200) {
  throw new Error(`Expected HTTP 200 from handleWorkspaceMcp tools/list, got ${res.status}`);
}

const text = await res.text();
let payload;
if (res.headers.get("content-type")?.includes("text/event-stream")) {
  const dataLine = text
    .split(/\r?\n/)
    .find((line) => line.startsWith("data:"))
    ?.slice(5)
    .trim();
  payload = JSON.parse(dataLine ?? "{}");
} else {
  payload = JSON.parse(text);
}

const registeredTools = (payload.result?.tools ?? []).map((t) => t.name).sort();

if (
  readmeTools.length !== registeredTools.length ||
  readmeTools.some((name, i) => name !== registeredTools[i])
) {
  console.error("README tools:", readmeTools);
  console.error("Registered tools:", registeredTools);
  throw new Error("Tool list mismatch between README.md and built dist/server.js");
}

console.log(`Verified ${registeredTools.length} tools match README.md 1:1.`);
