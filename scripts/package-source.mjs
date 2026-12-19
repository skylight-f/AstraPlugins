// 固定源码提交，编译过程不执行上游脚本。宿主另行固定可执行资源的摘要。
import { execFileSync } from "node:child_process";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const local = process.argv[2];
const ts = createRequire(resolve(local || ".", "package.json"))("typescript");
assert.equal(ts.version, "5.9.3");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const manifest = read("plugins/astra-source/plugin.json");
const { version, sourceCommit, name: id } = manifest;
assert.match(version, /^0\.1\.\d+$/);
assert.match(sourceCommit, /^[a-f0-9]{40}$/);
const source = (file) => {
  const path = "apps/desktop/src/renderer/code/" + file;
  return local
    ? readFileSync(resolve(local, path), "utf8")
    : execFileSync(
        "gh",
        [
          "api",
          "-H",
          "Accept: application/vnd.github.raw+json",
          "repos/skylight-f/Astra/contents/" + path + "?ref=" + sourceCommit,
        ],
        { encoding: "utf8" },
      );
};
const result = ts.transpileModule(source("ProjectSourceWorkspace.tsx"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  },
  reportDiagnostics: true,
});
assert.equal(result.diagnostics.length, 0);
const files = {
  "source.js":
    "export default function activate(require) {\nconst exports = {};\n" +
    result.outputText +
    "\nreturn exports.ProjectSourceWorkspace;\n}\n",
  "source.css": source("projectSourceWorkspace.css"),
};
const artifact = JSON.stringify({ manifest, files });
const hash = (data) => createHash("sha256").update(data).digest("hex");
const filename = id + "-" + version + ".astraplugin";
const release = {
  id,
  version,
  repository: "skylight-f/Astra",
  sourceCommit,
  surface: "project.source",
  apiVersion: 1,
  hostRange: ">=0.1.115 <0.2.0",
  capabilities: manifest.workbench.capabilities,
  artifact: {
    path: "/v1/plugins/" + id + "/" + version + "/" + filename,
    bytes: Buffer.byteLength(artifact),
    sha256: hash(artifact),
    contentSha256: hash(JSON.stringify(files)),
  },
};
console.log(release.artifact.sha256);
if (local) process.exit(0);
const keys = read("catalog/workbench-v2-auto-keys.json");
function signed(value, key, pub) {
  const privateKey = createPrivateKey(key);
  assert.equal(
    createPublicKey(privateKey)
      .export({ type: "spki", format: "der" })
      .toString("base64"),
    pub,
  );
  const payload = Buffer.from(JSON.stringify(value)).toString("base64");
  return {
    payload,
    signature: sign(null, Buffer.from(payload), privateKey).toString("base64"),
  };
}
const sequence = Date.now();
const index = {
  channel: "preview",
  sequence,
  expires: sequence + 90 * 86400000,
  revoked: read("catalog/revoked.json"),
  release: signed(release, process.env.ASTRA_RELEASE_KEY, keys.publisher),
};
const write = (path, data, flag = "w") =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag });
mkdirSync("dist", { recursive: true });
mkdirSync("plugins/astra-source/versions", { recursive: true });
writeFileSync("dist/" + filename, artifact);
write("plugins/astra-source/versions/" + version + ".json", release, "wx");
write("catalog/channels/preview.json", {
  ...read("catalog/channels/preview.json"),
  [id]: version,
});
write(
  "catalog/source-v1.json",
  signed(index, process.env.ASTRA_MARKET_KEY, keys.market),
);
