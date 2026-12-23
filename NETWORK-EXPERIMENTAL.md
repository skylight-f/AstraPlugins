# 网络管理 0.1.4 Apple Silicon 预览目录

本通道独立于现有工作台 preview 和 stable，不修改旧版官方清单，不让旧宿主加载新 ABI。API 3、内部 channel=experimental、仅 macOS arm64，最低 Astra 0.1.146；主包必须拥有经过审核的预览入口，默认关闭。0.1.4 调整设置界面与文案，不扩大权限、运行能力或网络接管范围。

## 审核并启用

未批准的 `catalog/network-experimental-release.json` 模板默认关闭，sourceCommit / expiresAt 为空；这种状态下签名任务会拒绝。主包及插件源完成审查、真实握手/异常退出验收后，由维护者把已推送到 skylight-f/Astra develop 的**精确 40 位提交**写入计划，设置 enabled=true、本次固定 sequence=3（已发布 0.1.3/sequence=2 为前任） 与未来 30 日内的 UTC expiry，并在市场 main 审查提交。必须先在本仓库配置 `network-experimental-release` GitHub Actions 环境的必需审核人、仅 main 允许部署，确认现有 `ASTRA_RELEASE_KEY` 仍与宿主固定公钥一致；不得把真实密钥取出到本地或传给其他仓库、PR、构建任务。发布者从 main 手动运行独立 workflow「实验网络插件签名发行」。构建前通过公开 GitHub REST GET 无凭据证明环境已经存在且保护完整；构建结束、签名前和发布前核对同一保护摘要，且签名前必须在该运行的审批历史中核验已配置个人 User 对同一环境的明确批准。无法获取/核验政策、类型或审批立即拒绝，不自动创建环境、不修改保护策略、不以管理员绕过替代人工审批。失败重试须新建手动运行（不复用旧 run attempt）。

三个阶段：
1. build（contents:read，无发行 Secret）：精确 checkout 已审核 Astra 提交，验证是 develop 祖先，锁定 pnpm 依赖和官方核心两个摘要/长度，生成**未签名**插件及完整对应 git archive 源码（含插件 GPLv3、本仓原有许可、依赖锁与 NOTICE），上传内部构建产物。不执行核心。
2. sign（contents:read，审核环境）：独立 checkout 同一精确 Astra 提交，仅以 git archive 回读并比对源码，不执行下载源码或插件。独立从 MetaCubeX 官方取得固定 gzip、验证两级摘要和字节长度。可信市场脚本检查严格 API/通道/版本/宿主/能力、制品内容与实际 SHA、源码包和来源，然后用现有 `ASTRA_RELEASE_KEY` 签名索引和发布证据（派生公开公钥必须匹配 `catalog/workbench-v2-auto-keys.json.publisher`）。秘密仅传给这一市场签名脚本。
3. publish（contents:write，没有签名密钥）：重新验两份签名、原始文件和固定计划，先向 `astra-network-v0.1.4` 草稿预发布上传四项附件，**不覆盖同名不同内容**，全部远端回读比对后发布 prerelease；再回读成功才前移 `catalog/astra-network-experimental-darwin-arm64.index.json` 并普通推送市场 main。失败可新建手动运行重试相同审核计划，仅复用完全匹配的已存在资产；草稿可补缺附件，公开预发布只读回核对，绝不改公开附件或重新编辑公开发行。不能有任何额外附件，旧版 0.1.3 的公开 tag、附件、审批运行保持不变；前任已签目录必须存在并精确验证旧版身份/sequence/旧附件 URL，不能重签覆盖同版或倒退。

新版本的四项独立附件：`astra-network-0.1.4-darwin-arm64.astraplugin`、`astra-network-0.1.4-source.tar.gz`、`astra-network-0.1.4-provenance.json`、`astra-network-0.1.4-experimental-darwin-arm64.index.json`。宿主固定目录文件路径不变，只有新版签名附件回读成功后才前移。Mihomo 不属于发布附件、Actions artifact 或市场 Git 内容。宿主从上游公开的 GPL-3.0-only v1.19.35 release 下载固定 Apple Silicon gzip，并双重完整性校验。来源、对应源码、许可见 https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.35 与 https://github.com/MetaCubeX/mihomo/tree/v1.19.35；精确 commit af0c8cd6fe314e01cad8bb6bfbe3df717262a1a0；源码/构建依赖及历史许可随上游提供，Astra 未修改或重发核心。以后升级上游或插件版本必须重新审查、更新固定 schema/摘要/版本及计划，再走独立发行步骤。

GitHub 公共 API 文档：[Get an environment](https://docs.github.com/en/rest/deployments/environments#get-an-environment)、[List deployment branch policies](https://docs.github.com/en/rest/deployments/branch-policies#list-deployment-branch-policies)、[Get the review history for a workflow run](https://docs.github.com/en/rest/actions/workflow-runs#get-the-review-history-for-a-workflow-run)。公共仓库支持匿名读操作；若后来需要认证，应仅使用 Actions:read 权限，不向构建或核验步骤传递发行 Secret。
