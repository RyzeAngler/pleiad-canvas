import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import openapiTS, { astToString } from "openapi-typescript";

const check = process.argv.includes("--check");
const header = "/** Generated from the Python contracts. Run bash scripts/gen-client.sh; do not edit. */\n";
function python(expression) {
  return JSON.parse(
    execFileSync(
      "uv",
      ["run", "--no-sync", "--project", "../backend", "python", "-c", expression],
      { encoding: "utf8" },
    ),
  );
}
function output(path, content) {
  if (!check) writeFileSync(path, content);
  else if (readFileSync(path, "utf8") !== content) {
    throw new Error(`${path} is stale. Run bash scripts/gen-client.sh.`);
  }
}
function refs(value, from = "#/$defs/", to = "#/components/schemas/") {
  if (typeof value === "string") return value.replace(from, to);
  if (Array.isArray(value)) return value.map((entry) => refs(entry, from, to));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, refs(entry, from, to)]));
  }
  return value;
}
if (!process.argv.includes("--events-only")) {
  const document = python(
    "import json; from app.main import create_app; print(json.dumps(create_app().openapi()))",
  );
  output("../contracts/openapi.json", JSON.stringify(document, null, 2) + "\n");
  output(
    "src/client/http.schema.json",
    JSON.stringify({ $defs: refs(document.components.schemas, "#/components/schemas/", "#/$defs/") }, null, 2) + "\n",
  );
  output("src/client/http.ts", header + astToString(await openapiTS(document)));
  output("src/client/schema.d.ts", header + 'export type * from "./http";\n');
}
if (!process.argv.includes("--http-only")) {
  const { schema, version } = python(
    "import json; from importlib.metadata import version; from app.domains.events.schemas import project_event_schema; print(json.dumps({'schema': project_event_schema(), 'version': version('pleiad')}))",
  );
  const { $defs, ...root } = schema;
  delete root.discriminator;
  const document = {
    openapi: "3.1.0",
    info: { title: "Canvas runtime events", version },
    paths: {},
    components: { schemas: refs({ ...$defs, ProjectEvent: root }) },
  };
  const eventsJson = JSON.stringify(schema, null, 2) + "\n";
  output("../contracts/events.schema.json", eventsJson);
  output("src/client/events.schema.json", eventsJson);
  output("src/client/events.ts", header + astToString(await openapiTS(document)));
}
console.log(check ? "Generated contracts are current." : "Generated HTTP and runtime event contracts.");
