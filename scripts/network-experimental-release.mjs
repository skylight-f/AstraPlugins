import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
} from "node:crypto";
import {
  readFileSync,
  lstatSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";

// 本文件只属于可信市场仓库，签名阶段绝不加载下载的 Astra 源码或插件代码。
const id = "astra-network",
  version = "0.1.5",
  previousVersion = "0.1.4",
  sequence = 4,
  arch = "arm64",
  channel = "experimental",
  minHostVersion = "0.1.162";
const names = {
  artifact: `${id}-${version}-darwin-${arch}.astraplugin`,
  source: `${id}-${version}-source.tar.gz`,
  index: `${id}-${version}-experimental-darwin-${arch}.index.json`,
  provenance: `${id}-${version}-provenance.json`,
};
const catalogIndex = `${id}-experimental-darwin-${arch}.index.json`;
const releaseUrl = `https://github.com/skylight-f/AstraPlugins/releases/download/${id}-v${version}/`;
const official = {
  url: "https://github.com/MetaCubeX/mihomo/releases/download/v1.19.35/mihomo-darwin-arm64-v1.19.35.gz",
  sha256: "059cdc6ea7b10b4fdbf61be6541160a833a095f53ba1618aec3363a8c37c0f05",
  bytes: 56733090,
  compressedSha256:
    "82964a173f0c8741e22cf361dd9b78da1e8840c02ec0a1af6b5aa849a684aed7",
  compressedBytes: 20665854,
  version: "v1.19.35",
  license: "GPL-3.0-only",
};
const upstreamCommit = "af0c8cd6fe314e01cad8bb6bfbe3df717262a1a0";
const maxArchive = 256 * 1024 * 1024,
  maxPlugin = 8 * 1024 * 1024;
const publisher = JSON.parse(
  readFileSync("catalog/workbench-v2-auto-keys.json", "utf8"),
).publisher;
const publicKey = {
  key: Buffer.from(publisher, "base64"),
  format: "der",
  type: "spki",
};
const sha = (data) => createHash("sha256").update(data).digest("hex");
function exact(object, keys) {
  assert(object && typeof object === "object" && !Array.isArray(object));
  assert.deepEqual(Object.keys(object).sort(), [...keys].sort());
}
function file(path, max) {
  const info = lstatSync(path);
  assert(
    info.isFile() &&
      !info.isSymbolicLink() &&
      info.size > 0 &&
      info.size <= max,
    "文件类型或大小无效",
  );
  const data = readFileSync(path);
  assert.equal(data.length, info.size);
  return data;
}
function readPlan() {
  const plan = JSON.parse(
    file("catalog/network-experimental-release.json", 4096),
  );
  exact(plan, ["enabled", "sourceCommit", "sequence", "expiresAt"]);
  assert.equal(plan.enabled, true, "实验版发布计划尚未获审核启用");
  assert.match(plan.sourceCommit, /^[a-f0-9]{40}$/u);
  assert.equal(plan.sequence, sequence, "本次发行只允许固定 sequence");
  const until = new Date(plan.expiresAt);
  assert(
    Number.isFinite(until.getTime()) &&
      until.toISOString() === plan.expiresAt &&
      until.getTime() > Date.now() &&
      until.getTime() <= Date.now() + 30 * 86400000,
    "有效期须为未来 30 日内 UTC 时间",
  );
  return plan;
}
function unpack(envelope) {
  exact(envelope, ["payload", "signature"]);
  const bytes = Buffer.from(envelope.payload, "base64"),
    sig = Buffer.from(envelope.signature, "base64");
  assert.equal(bytes.toString("base64"), envelope.payload);
  assert.equal(sig.toString("base64"), envelope.signature);
  assert(
    sig.length === 64 && verify(null, bytes, publicKey, sig),
    "市场发布者签名无效",
  );
  return JSON.parse(bytes);
}
function signEnvelope(payload, key) {
  return (
    JSON.stringify({
      payload: payload.toString("base64"),
      signature: sign(null, payload, key).toString("base64"),
    }) + "\n"
  );
}
function checkPrevious(plan) {
  // 独立验证已发布旧版目录，而非按新版附件名称或新版 schema 重新解释旧版。
  // 前一版 0.1.4 使用 API 3 和旧宿主下限，必须按原签名目录核验。
  const previousPath = join("catalog", catalogIndex);
  assert(existsSync(previousPath), "缺少已经发布的前任实验目录");
  const previous = unpack(JSON.parse(file(previousPath, 48 * 1024)));
  assert.equal(previous.id, id);
  assert.equal(previous.version, previousVersion);
  assert.equal(previous.apiVersion, 3);
  assert.equal(previous.channel, channel);
  assert.equal(previous.minHostVersion, "0.1.146");
  assert.equal(previous.platform, "darwin");
  assert.equal(previous.arch, arch);
  assert.equal(previous.sequence, sequence - 1);
  assert.equal(plan.sequence, previous.sequence + 1);
  exact(previous.artifact, ["url", "sha256", "bytes"]);
  assert.equal(
    previous.artifact.url,
    `https://github.com/skylight-f/AstraPlugins/releases/download/${id}-v${previousVersion}/${id}-${previousVersion}-darwin-${arch}.astraplugin`,
  );
  assert.match(previous.artifact.sha256, /^[a-f0-9]{64}$/u);
  assert(
    Number.isSafeInteger(previous.artifact.bytes) &&
      previous.artifact.bytes > 0 &&
      previous.artifact.bytes <= maxPlugin,
  );
  assert.deepEqual(previous.core, official);
}
function validatePayload(payload, plan, plugin) {
  exact(payload, [
    "id",
    "version",
    "apiVersion",
    "channel",
    "minHostVersion",
    "platform",
    "arch",
    "sequence",
    "expiresAt",
    "artifact",
    "core",
  ]);
  assert.deepEqual(
    {
      id: payload.id,
      version: payload.version,
      apiVersion: payload.apiVersion,
      channel: payload.channel,
      minHostVersion: payload.minHostVersion,
      platform: payload.platform,
      arch: payload.arch,
      sequence: payload.sequence,
      expiresAt: payload.expiresAt,
    },
    {
      id,
      version,
      apiVersion: 4,
      channel,
      minHostVersion,
      platform: "darwin",
      arch,
      sequence: plan.sequence,
      expiresAt: plan.expiresAt,
    },
  );
  exact(payload.artifact, ["url", "sha256", "bytes"]);
  assert.deepEqual(payload.artifact, {
    url: releaseUrl + names.artifact,
    sha256: sha(plugin),
    bytes: plugin.length,
  });
  assert.deepEqual(payload.core, official);
  const bundle = JSON.parse(plugin);
  exact(bundle, ["manifest", "files"]);
  assert.deepEqual(bundle.manifest, {
    id,
    version,
    apiVersion: 4,
    channel,
    minHostVersion,
    platform: "darwin",
    arch,
    entry: "index.html",
    worker: "worker.cjs",
    capabilities: ["proxy.local", "proxy.astra", "proxy.system"],
  });
  exact(bundle.files, ["index.html", "plugin.js", "plugin.css", "worker.cjs"]);
  assert(
    Object.values(bundle.files).every(
      (x) => typeof x === "string" && x.length > 0,
    ),
  );
  assert(
    bundle.files["worker.cjs"].includes("YAML 依赖许可："),
    "worker 未携带 YAML 许可",
  );
}
function provenance(plan, plugin, source) {
  return {
    schemaVersion: 1,
    channel,
    id,
    version,
    sourceCommit: plan.sourceCommit,
    source: {
      repository: "skylight-f/Astra",
      url: releaseUrl + names.source,
      sha256: sha(source),
      bytes: source.length,
      license: "GPL-3.0-only",
    },
    artifact: {
      url: releaseUrl + names.artifact,
      sha256: sha(plugin),
      bytes: plugin.length,
    },
    core: {
      ...official,
      upstreamCommit,
      sourceUrl: "https://github.com/MetaCubeX/mihomo/tree/v1.19.35",
      redistributed: false,
    },
  };
}
function verifyCore(path) {
  const gz = file(path, official.compressedBytes);
  assert.equal(gz.length, official.compressedBytes);
  assert.equal(sha(gz), official.compressedSha256);
  const raw = gunzipSync(gz, { maxOutputLength: 64 * 1024 * 1024 });
  assert.equal(raw.length, official.bytes);
  assert.equal(sha(raw), official.sha256);
  assert(
    raw.length >= 32 &&
      raw.readUInt32LE(0) === 0xfeedfacf &&
      raw.readUInt32LE(4) === 0x0100000c &&
      raw.readUInt32LE(12) === 2,
  );
}
function checkSource(source) {
  assert(
    source[0] === 0x1f && source[1] === 0x8b,
    "对应源码须为精确 git archive gzip",
  );
}
try {
  const [mode, dir, corePath, out] = process.argv.slice(2);
  const plan = readPlan();
  checkPrevious(plan);
  if (mode === "plan") {
    process.stdout.write(
      `source_commit=${plan.sourceCommit}\nsequence=${plan.sequence}\nexpires_at=${plan.expiresAt}\n`,
    );
    process.exit(0);
  }
  assert(dir, "缺少独立构建产物目录");
  const plugin = file(join(dir, names.artifact), maxPlugin),
    source = file(join(dir, names.source), maxArchive);
  checkSource(source);
  if (mode === "verify-unsigned" || mode === "sign") {
    assert(corePath, "缺少独立获取的官方 gzip 用于双重核验");
    verifyCore(corePath);
    const payloadBytes = file(
        join(dir, "unsigned-network-release.json"),
        48 * 1024,
      ),
      payload = JSON.parse(payloadBytes);
    validatePayload(payload, plan, plugin);
    if (mode === "sign") {
      assert(out, "缺少新的签名输出目录");
      const key = createPrivateKey(process.env.ASTRA_RELEASE_KEY ?? "");
      assert.equal(key.asymmetricKeyType, "ed25519");
      assert.equal(
        createPublicKey(key)
          .export({ format: "der", type: "spki" })
          .toString("base64"),
        publisher,
        "市场发行密钥不匹配宿主公钥",
      );
      const signedIndex = signEnvelope(payloadBytes, key),
        signedProvenance = signEnvelope(
          Buffer.from(JSON.stringify(provenance(plan, plugin, source))),
          key,
        );
      validatePayload(unpack(JSON.parse(signedIndex)), plan, plugin);
      assert.deepEqual(
        unpack(JSON.parse(signedProvenance)),
        provenance(plan, plugin, source),
      );
      mkdirSync(out, { mode: 0o700 });
      copyFileSync(join(dir, names.artifact), join(out, names.artifact));
      copyFileSync(join(dir, names.source), join(out, names.source));
      writeFileSync(join(out, names.index), signedIndex, {
        flag: "wx",
        mode: 0o600,
      });
      writeFileSync(join(out, names.provenance), signedProvenance, {
        flag: "wx",
        mode: 0o600,
      });
    }
  } else if (mode === "verify-signed") {
    validatePayload(
      unpack(JSON.parse(file(join(dir, names.index), 48 * 1024))),
      plan,
      plugin,
    );
    assert.deepEqual(
      unpack(JSON.parse(file(join(dir, names.provenance), 48 * 1024))),
      provenance(plan, plugin, source),
    );
  } else throw Error("未知的网络市场发行操作");
  process.stdout.write("实验网络插件发行证据核验通过。\n");
} catch (error) {
  console.error(
    "实验网络插件发行拒绝：" +
      (error instanceof Error && error.code === "ERR_ASSERTION"
        ? "签名、发行计划或文件证据不符合固定约束。"
        : "读取或校验失败。"),
  );
  process.exitCode = 1;
}
