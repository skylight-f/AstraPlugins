// 只读取公开发行资产，不在持有签名密钥的进程里执行上游代码。
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import assert from "node:assert/strict";

const repo = "skylight-f/AstraGit";
const api = (path) =>
  JSON.parse(
    execFileSync("gh", ["api", "repos/" + repo + "/" + path], {
      encoding: "utf8",
    }),
  );
const upstream = api("releases/latest");
const tag = upstream.tag_name;
assert.match(tag, /^v0\.1\.\d+$/);
assert(!upstream.draft && !upstream.prerelease);
const commit = api("commits/" + tag).sha;
assert.match(commit, /^[a-f0-9]{40}$/);
const asset = upstream.assets.find(
  (item) => item.name === "workbench-plugin.json",
);
if (!asset && tag === "v0.1.56") process.exit(0);
assert(asset && asset.size > 0 && asset.size <= 17 * 1024 * 1024);
const hostName = "workbench-host-" + tag.slice(1) + "-host.1.tgz";
const hostAsset = upstream.assets.find((item) => item.name === hostName);
assert.match(hostAsset.digest, /^sha256:[a-f0-9]{64}$/);
const raw = execFileSync(
  "gh",
  ["release", "download", tag, "-R", repo, "-p", asset.name, "-O", "-"],
  { maxBuffer: 18 * 1024 * 1024 },
);
assert.equal(
  asset.digest,
  "sha256:" + createHash("sha256").update(raw).digest("hex"),
);
const { sourceCommit, manifest, files, hostDigest } = JSON.parse(raw);
assert.equal(sourceCommit, commit);
assert.match(hostDigest, /^[a-f0-9]{64}$/);
assert.deepEqual(Object.keys(files).sort(), [
  "index.html",
  "plugin.css",
  "plugin.js",
]);
assert(
  Object.values(files).every(
    (value) => typeof value === "string" && value.length,
  ),
);

const read = (path) => readFileSync(path, "utf8");
const hash = (data) => createHash("sha256").update(data).digest("hex");
function write(file, value, immutable = false) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", {
    flag: immutable ? "wx" : "w",
  });
}
const pub = (k) =>
  createPublicKey(k).export({ type: "spki", format: "der" }).toString("base64");
function signed(data, k) {
  const payload = Buffer.from(JSON.stringify(data)).toString("base64");
  return {
    payload,
    signature: sign(null, Buffer.from(payload), k).toString("base64"),
  };
}
const { name: id, version, workbench: w } = manifest;
if (
  id !== "astra-git" ||
  version !==
    JSON.parse(
      Buffer.from(
        api("contents/apps/plugin/package.json?ref=" + commit).content,
        "base64",
      ),
    ).version ||
  w.surface !== "project.git" ||
  (w.navigation !== undefined &&
    (w.navigation?.icon !== "git-branch" ||
      typeof w.navigation.title !== "string" ||
      !w.navigation.title.trim() ||
      w.navigation.title.length > 32 ||
      ![undefined, "right", "left"].includes(w.navigation.placement))) ||
  w.entry !== "dist/index.html" ||
  w.apiVersion !== 2 ||
  JSON.stringify(w.capabilities) !==
    '["git.read","git.write","git.remote","git.message","git.review","git.tools","editor.open"]'
)
  throw Error("不兼容的工作台");
// 预览阶段只递增第三段。历史 0.2.0 附件保留，不参与 0.1 系列排序。
const patches = readdirSync("plugins/astra-git/versions").flatMap((name) => {
  const match = /^0\.1\.(\d+)\.json$/.exec(name);
  return match ? [Number(match[1])] : [];
});
const highest = Math.max(...patches);
assert.match(version, /^0\.1\.\d+$/);
const record = "plugins/astra-git/versions/" + version + ".json";
if (existsSync(record)) {
  assert.equal(JSON.parse(read(record)).sourceCommit, commit);
  process.exit(0);
}
assert(Number(version.split(".")[2]) > highest, "禁止覆盖或倒退插件版本");
const archive = execFileSync(
  "gh",
  ["release", "download", tag, "-R", repo, "-p", hostName, "-O", "-"],
  { maxBuffer: 32 * 1024 * 1024 },
);
const sha256 = createHash("sha256").update(archive).digest("hex");
assert.equal(hostAsset.digest, "sha256:" + sha256);
const digest = execFileSync(
  "python3",
  ["scripts/host-digest.py", commit, tag.slice(1)],
  { input: archive, encoding: "utf8" },
).trim();
const host = { tag, digest, sha256 };
const publisher = createPrivateKey(process.env.ASTRA_RELEASE_KEY);
const market = createPrivateKey(process.env.ASTRA_MARKET_KEY);
assert.deepEqual(
  { market: pub(market), publisher: pub(publisher) },
  JSON.parse(read("catalog/workbench-v2-auto-keys.json")),
);
const artifact = JSON.stringify({ manifest, files });
assert(Buffer.byteLength(artifact) <= 16 * 1024 * 1024);
const filename = id + "-" + version + ".astraplugin";
const release = {
  id,
  version,
  repository: "skylight-f/AstraGit",
  surface: w.surface,
  sourceCommit: commit,
  apiVersion: 2,
  hostRange: ">=0.1.111 <0.2.0",
  capabilities: w.capabilities,
  artifact: {
    path: "/v1/plugins/" + id + "/" + version + "/" + filename,
    bytes: Buffer.byteLength(artifact),
    sha256: hash(artifact),
    contentSha256: hash(JSON.stringify(files)),
  },
};
const sequence = Date.now();
const index = {
  channel: "preview",
  sequence,
  expires: sequence + 90 * 86400000,
  revoked: JSON.parse(read("catalog/revoked.json")),
  host,
  release: signed({ ...release, entry: w.entry }, publisher),
};
write("plugins/" + id + "/versions/" + version + ".json", release, true);
write("catalog/channels/preview.json", {
  ...JSON.parse(read("catalog/channels/preview.json")),
  [id]: version,
});
write("catalog/workbench-v2-auto.json", signed(index, market));
mkdirSync("dist", { recursive: true });
writeFileSync("dist/" + filename, artifact);
