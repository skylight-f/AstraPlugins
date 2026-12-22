import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

// 签名环境只检查内容，禁止导入或执行待发布的程序。
export function verifyRuntime(runtime) {
  assert.equal(runtime.api, 1);
  const data = Buffer.from(runtime.contents, "base64");
  assert.equal(createHash("sha256").update(data).digest("hex"), runtime.digest);
  const entries = JSON.parse(gunzipSync(data, { maxOutputLength: 48 * 1024 * 1024 }));
  assert(Array.isArray(entries) && entries.length <= 10000);
  const paths = new Set();
  for (const [path, bytes, executable] of entries) {
    assert.match(path, /^(node_modules|git-flow-avh)\/[\w@./+-]+$/);
    assert(path.split("/").every(name => !name.endsWith(".") && name.length));
    assert(!paths.has(path.toLowerCase()));
    paths.add(path.toLowerCase());
    assert.equal(typeof bytes, "string");
    assert.equal(Boolean(executable), path === "git-flow-avh/git-flow");
  }
  assert(paths.has("node_modules/@astragit/git-server/dist/pluginworker.js"));
  assert(paths.has("git-flow-avh/git-flow"));
}
