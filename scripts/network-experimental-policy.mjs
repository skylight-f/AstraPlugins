import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const repository = "skylight-f/AstraPlugins";
const environmentName = "network-experimental-release";
const baseUrl = `https://api.github.com/repos/${repository}`;
const environmentPath = `/environments/${environmentName}`;

/** 只允许 GitHub 公共 REST GET。并不创建环境、批准部署、读取或携带任何凭据。 */
async function readPublicApi(path, fetcher) {
  const response = await fetcher(baseUrl + path, {
    method: "GET",
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2026-03-10",
      "User-Agent": "AstraPlugins-network-experimental-policy",
      "Cache-Control": "no-cache",
    },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status !== 200)
    throw new Error(
      `GitHub 公开保护策略 API 无法核验（HTTP ${response.status}）。`,
    );
  // 若返回的第一页还存在下一页，绝不能把未读到的额外分支策略误判为唯一 main。
  if (/rel="next"/u.test(response.headers.get("link") ?? ""))
    throw new Error("保护策略有尚未核验的分页。");
  return response.json();
}

/** 保护策略投影必须来自真实现存环境。只在内存比较 ID，输出仅为不可逆策略摘要。 */
export function projectNetworkPolicy(environment, branchPage) {
  assert(
    environment &&
      environment.name === environmentName &&
      Number.isSafeInteger(environment.id) &&
      environment.id > 0,
    "缺少现存实验签名环境。",
  );
  assert(Array.isArray(environment.protection_rules), "环境保护规则无法核验。");
  const required = environment.protection_rules.filter(
    (rule) => rule.type === "required_reviewers",
  );
  assert(
    required.length === 1 &&
      Number.isSafeInteger(required[0].id) &&
      Array.isArray(required[0].reviewers) &&
      required[0].reviewers.length > 0,
    "缺少必需审查人。",
  );
  const reviewers = required[0].reviewers;
  // 个人维护者直接配置 GitHub User；团队成员关系无法通过匿名 API 完整核验，不接受团队或 Bot 替代。
  assert(
    reviewers.every(
      (entry) =>
        entry.type === "User" &&
        entry.reviewer?.type === "User" &&
        Number.isSafeInteger(entry.reviewer.id) &&
        entry.reviewer.id > 0 &&
        typeof entry.reviewer.login === "string" &&
        !/\[bot\]$/iu.test(entry.reviewer.login),
    ),
    "实验签名仅接受明确配置的个人 User 审查人。",
  );
  const reviewerIds = reviewers
    .map((entry) => entry.reviewer.id)
    .sort((a, b) => a - b);
  assert(
    new Set(reviewerIds).size === reviewerIds.length &&
      typeof required[0].prevent_self_review === "boolean",
    "必需审查人规则不完整或有歧义。",
  );
  assert(
    environment.deployment_branch_policy?.protected_branches === false &&
      environment.deployment_branch_policy?.custom_branch_policies === true,
    "必须使用仅指定分支的部署策略。",
  );
  assert(
    branchPage?.total_count === 1 &&
      Array.isArray(branchPage.branch_policies) &&
      branchPage.branch_policies.length === 1,
    "必须且只能允许 main 分支。",
  );
  const branch = branchPage.branch_policies[0];
  // 官方 API 允许 branch / tag 同名；没有明确 type 也不能认定为 main 分支。
  assert(
    branch.name === "main" &&
      branch.type === "branch" &&
      Number.isSafeInteger(branch.id) &&
      branch.id > 0,
    "必须且只能允许类型为 branch 的精确 main。",
  );
  const projection = {
    environmentId: environment.id,
    reviewerRuleId: required[0].id,
    reviewerIds,
    preventSelfReview: required[0].prevent_self_review,
    branchPolicyId: branch.id,
  };
  return {
    ...projection,
    stamp: createHash("sha256")
      .update(JSON.stringify(projection))
      .digest("hex"),
  };
}

/** GitHub 的实际审核记录必须属于本次运行、同一环境和具体个人审查人；不能靠管理员绕过或 Bot 记录。 */
export function verifyNetworkApproval(approvals, policy) {
  assert(Array.isArray(approvals), "无法核验签名审批。");
  const matching = approvals.filter(
    (approval) =>
      Array.isArray(approval.environments) &&
      approval.environments.some(
        (env) =>
          env.id === policy.environmentId && env.name === environmentName,
      ),
  );
  assert(
    !matching.some((approval) => approval.state === "rejected"),
    "本次签名审批已被拒绝。",
  );
  assert(
    matching.some(
      (approval) =>
        approval.state === "approved" &&
        approval.user?.type === "User" &&
        policy.reviewerIds.includes(approval.user.id) &&
        typeof approval.user.login === "string" &&
        !/\[bot\]$/iu.test(approval.user.login),
    ),
    "未核验到本次运行由已配置个人审查人明确批准。",
  );
}

export async function readNetworkPolicy(fetcher = globalThis.fetch) {
  const environment = await readPublicApi(environmentPath, fetcher);
  const branches = await readPublicApi(
    environmentPath + "/deployment-branch-policies?per_page=100&page=1",
    fetcher,
  );
  return projectNetworkPolicy(environment, branches);
}

export async function checkNetworkPolicy({
  mode,
  expected,
  context,
  fetcher = globalThis.fetch,
}) {
  assert(
    context.GITHUB_REPOSITORY === repository &&
      context.GITHUB_REF === "refs/heads/main" &&
      context.GITHUB_EVENT_NAME === "workflow_dispatch" &&
      context.GITHUB_RUN_ATTEMPT === "1",
    "必须是该市场 main 的新手动运行；禁止复用旧运行审批。",
  );
  const policy = await readNetworkPolicy(fetcher);
  if (mode === "preflight") return policy.stamp;
  assert(mode === "recheck" || mode === "approved", "未知的发布保护核验模式。");
  assert(
    typeof expected === "string" &&
      /^[a-f0-9]{64}$/u.test(expected) &&
      expected === policy.stamp,
    "保护策略与构建前快照不一致。",
  );
  if (mode === "approved") {
    assert(
      typeof context.GITHUB_RUN_ID === "string" &&
        /^[1-9]\d{0,18}$/u.test(context.GITHUB_RUN_ID),
      "缺少可信运行身份。",
    );
    const approvals = await readPublicApi(
      `/actions/runs/${context.GITHUB_RUN_ID}/approvals`,
      fetcher,
    );
    verifyNetworkApproval(approvals, policy);
  }
  return policy.stamp;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const [mode, expected] = process.argv.slice(2);
    const stamp = await checkNetworkPolicy({
      mode,
      expected,
      context: process.env,
    });
    process.stdout.write(
      mode === "preflight"
        ? `policy_stamp=${stamp}\n`
        : "实验签名环境保护核验通过。\n",
    );
  } catch (error) {
    // 不输出 API 对象、审查人身份或批准评论；仅返回固定保护拒绝原因。
    const message =
      error instanceof assert.AssertionError ||
      (error instanceof Error &&
        /^GitHub 公开保护策略 API|^保护策略有/u.test(error.message))
        ? error.message
        : "GitHub 公开保护策略不可用。";
    process.stderr.write(`实验签名已拒绝：${message}\n`);
    process.exitCode = 1;
  }
}
