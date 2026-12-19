import { createHash, verify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const base = existsSync("catalog/workbench-v2-auto.json") ? "catalog/workbench-v2-auto" : "catalog/workbench-v2-host";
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
const index = unpack(read(base + ".json"), keys.market);
assert.equal(index.channel, "preview");
assert(index.expires > Date.now());
assert.deepEqual(index.revoked, read("catalog/revoked.json"));
const { entry, ...release } = unpack(index.release, keys.publisher);
assert.equal(entry, "dist/index.html");
assert.equal(release.apiVersion, 2);
assert.deepEqual(release.capabilities, [
  "git.read",
  "git.write",
  "git.remote",
  "git.message",
  "git.review",
  "git.tools",
  "editor.open",
]);
assert.deepEqual(read("catalog/channels/preview.json"), {
  [release.id]: release.version,
});
assert.deepEqual(
  release,
  read("plugins/" + release.id + "/versions/" + release.version + ".json"),
);
if (process.argv[2]) {
  const bytes = readFileSync(process.argv[2]);
  assert.equal(bytes.length, release.artifact.bytes);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    release.artifact.sha256,
  );
  assert.equal(
    createHash("sha256")
      .update(JSON.stringify(JSON.parse(bytes).files))
      .digest("hex"),
    release.artifact.contentSha256,
  );
}
console.log("预览签名和发行记录一致", release.id, release.version);
