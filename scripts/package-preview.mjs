// 仅生成预览通道的发行材料。私钥来自发布环境，首次引导仅在内存中签名一次。
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";

const source = resolve(process.argv[2]);
const git = (...args) =>
  execFileSync("git", ["-C", source, ...args], { encoding: "utf8" }).trim();
if (
  git("status", "--porcelain") ||
  !/github\.com[:/]skylight-f\/AstraGit\.git$/.test(
    git("remote", "get-url", "origin"),
  )
)
  throw Error("请使用干净的 AstraGit 工作树");
const commit = git("rev-parse", "HEAD");
if (commit !== git("rev-parse", "origin/main"))
  throw Error("需要已发布的 main 提交");
const read = (path) => readFileSync(path, "utf8");
const hash = (data) => createHash("sha256").update(data).digest("hex");
function write(file, value, immutable = false) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", {
    flag: immutable ? "wx" : "w",
  });
}
function key(name) {
  if (process.env[name]) return createPrivateKey(process.env[name]);
  if (!process.argv.includes("--bootstrap-preview")) throw Error(name);
  return generateKeyPairSync("ed25519").privateKey;
}
const publisher = key("ASTRA_RELEASE_KEY");
const market = key("ASTRA_MARKET_KEY");
const pub = (k) =>
  createPublicKey(k).export({ type: "spki", format: "der" }).toString("base64");
function signed(data, k) {
  const payload = Buffer.from(JSON.stringify(data)).toString("base64");
  return {
    payload,
    signature: sign(null, Buffer.from(payload), k).toString("base64"),
  };
}
const root = source + "/apps/plugin/";
const manifest = JSON.parse(read(root + ".codex-plugin/plugin.json"));
const { name: id, version, workbench: w } = manifest;
if (
  id !== "astra-git" ||
  version !== JSON.parse(read(root + "package.json")).version ||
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
const next = "0.1." + (Math.max(...patches) + 1);
if (version !== next) throw Error("Astra Git 下一预览版本应为 " + next);
// 构建子进程不继承发布密钥与令牌。
const env = Object.fromEntries(
  ["HOME", "PATH", "LANG", "TMPDIR", "PNPM_HOME"].flatMap((name) =>
    process.env[name] ? [[name, process.env[name]]] : [],
  ),
);
execFileSync("pnpm", ["build:plugin"], { cwd: source, stdio: "inherit", env });
const files = Object.fromEntries(
  ["index.html", "plugin.js", "plugin.css"].map((name) => [
    name,
    read(root + "dist/" + name),
  ]),
);
const artifact = JSON.stringify({ manifest, files });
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
  release: signed({ ...release, entry: w.entry }, publisher),
};
write("plugins/" + id + "/versions/" + version + ".json", release, true);
write("catalog/channels/preview.json", { [id]: version });
write("catalog/workbench-v2-host.json", signed(index, market));
write("catalog/workbench-v2-host-keys.json", {
  market: pub(market),
  publisher: pub(publisher),
});
mkdirSync("dist", { recursive: true });
writeFileSync("dist/" + filename, artifact);
