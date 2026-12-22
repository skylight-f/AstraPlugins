import { createHash, verify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
import { verifyRuntime } from "./verify-runtime.mjs";
const base = existsSync("catalog/workbench-v2-auto.json")
  ? "catalog/workbench-v2-auto"
  : "catalog/workbench-v2-host";
const keys = read(base + "-keys.json");
function unpack({ payload, signature }, key) {
  assert(
    verify(
      null,
      Buffer.from(payload),
      { key: Buffer.from(key, "base64"), type: "spki", format: "der" },
      Buffer.from(signature, "base64"),
    ),
  );
  return JSON.parse(Buffer.from(payload, "base64"));
}
const independent = existsSync("catalog/workbench-runtime-v1.json");
const index = unpack(read(independent ? "catalog/workbench-runtime-v1.json" : base + ".json"), keys.market);
assert.equal(index.channel, "preview");
assert(index.expires > Date.now());
assert.deepEqual(index.revoked, read("catalog/revoked.json"));
const { entry, ...release } = unpack(index.release, keys.publisher);
assert.equal(entry, "dist/index.html");
assert.equal(release.apiVersion, 2);
if (independent) assert.equal(release.hostRange, "astra-git-runtime/1");
assert.deepEqual(release.capabilities, [
  "git.read",
  "git.write",
  "git.remote",
  "git.message",
  "git.review",
  "git.tools",
  "editor.open",
]);
assert.equal(
  read("catalog/channels/preview.json")[release.id],
  release.version,
);
assert.deepEqual(
  release,
  read("plugins/" + release.id + "/versions/" + release.version + ".json"),
);
const channels = read("catalog/channels/preview.json");
let target = release;
if (channels["astra-source"]) {
  const source = unpack(read("catalog/source-v1.json"), keys.market);
  assert.equal(source.channel, "preview");
  assert.deepEqual(source.revoked, read("catalog/revoked.json"));
  const record = unpack(source.release, keys.publisher);
  assert.equal(record.id, "astra-source");
  assert.equal(record.version, channels["astra-source"]);
  assert.deepEqual(record.capabilities, ["source.read", "source.write"]);
  assert.deepEqual(
    record,
    read("plugins/astra-source/versions/" + record.version + ".json"),
  );
  if (process.argv[2]?.includes("astra-source-")) {
    assert(source.expires > Date.now());
    target = record;
  }
}
if (process.argv[2]) {
  const bytes = readFileSync(process.argv[2]);
  if (independent && target === release) verifyRuntime(JSON.parse(bytes).runtime);
  assert.equal(bytes.length, target.artifact.bytes);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    target.artifact.sha256,
  );
  assert.equal(
    createHash("sha256")
      .update(JSON.stringify(JSON.parse(bytes).files))
      .digest("hex"),
    target.artifact.contentSha256,
  );
}
console.log("预览签名和发行记录一致", target.id, target.version);
