# Astra 官方插件市场

Astra 客户端通过 Git 市场读取根目录 marketplace.json。旧版清单为空，桌面工作台单独走签名预览目录。工作台插件使用单独的发行目录，旧客户端不加载工作台包。

## 提审

1. 在 catalog/official.json 登记插件 ID、源码仓库及唯一工具位。由市场维护者审核身份和权限。
2. 从插件仓库构建发行包。按 schemas/catalog.json 将发行描述追加到 plugins/插件名/versions/版本.json。已发行记录不覆盖，不提交安装包、密钥或用户数据。
3. 在 catalog/channels/preview.json 设置插件 ID 对应的版本字符串。在真实宿主验收后，单独提审 stable.json，沿用同一份发行记录。
4. 撤回时向 catalog/revoked.json 追加 id、version、sha256 和 reason，同时移除或回退相关通道指针。

## 校验

使用 Python 3.12 和 jsonschema 4.23.0 运行 `python3 scripts/validate.py`。当前工作流只检查结构、身份绑定、路径、版本引用和撤回状态，不执行发布。正式上架还需要签名验证、制品回读和受保护的发布环境。

## 桌面预览通道

Astra Git 0.1.4 通过 catalog/workbench-v2-host.json 提供，catalog/workbench-v2-links.json 保留 0.1.3 供旧宿主安装，catalog/workbench-v2.json 保留 0.1.2 供旧宿主安装，旧的 catalog/preview.json 保留只读版，旧版 marketplace.json 不展示工作台。宿主独立固定目录和发行公钥，下载 GitHub 预发布 astra-git-v0.1.4 的 astra-git-0.1.4.astraplugin 附件。安装包仅包含清单和三项静态资源，安装时不执行依赖脚本。

预览阶段只递增第三段版本号，两个插件清单必须一致。历史 0.2.0 保留供追溯，0.1.4 接续 0.1.3，更新顺序以签名目录序号为准。

推送 AstraGit main 后等待独立版正式发行。市场每 15 分钟尝试读取最新公开发行，也可手动运行「同步 AstraGit 正式发行」。流水线只读取发行资产，不执行上游代码。核对标签提交和 GitHub 附件摘要后，使用本仓库 Actions Secrets 中的 ASTRA_RELEASE_KEY 与 ASTRA_MARKET_KEY 分别签名。公钥由宿主独立固定。校验目录、发布预览附件并回读比对成功后才更新 catalog/workbench-runtime-v1.json。相同提交重复运行跳过，未完成的同版本只复用字节完全相同的附件。历史工作台目录保留给旧版宿主。只更新预览通道，用户在插件市场确认更新。目录有效期 90 天，到期不接受新安装，已验签版本可离线运行。


## 工作台宿主服务

新版插件包含 API v2 界面和 astra-git-runtime/1 后端。整包摘要由发行签名保护，市场对目录单独签名。签名任务只解析文件清单，不执行应用代码。Astra 确认授权后以当前系统用户权限启动独立进程，宿主保留模型访问凭据。首次上线先部署市场流程，再发布包含后端的 AstraGit，确认新目录可读后发布支持该协议的 Astra。旧版继续读取 workbench-v2-auto.json。

旧版宿主使用固定发行提交的 AstraGit 工作树，运行 `python3 scripts/package-host.py ../AstraGit`。将 dist/workbench-host-*.tgz 作为宿主构建依赖发布，在 Astra 的 desktop 包和锁文件中固定下载地址与完整性。Git Flow 资源由宿主打包到 resources/git-flow-avh。旧版插件本身不加载 Node 代码。API v2 工作台在宿主授权范围内共享独立版的 Git 服务、补丁和归档助手。宿主管理模型配置、凭据与用量。禁用或卸载插件时，宿主撤销其入口。

### 工作区入口

插件可在签名清单的 `workbench.navigation` 中声明 `title`、`icon` 和 `placement`。同一插件只能选择一个位置。宿主按已验证的 `surface` 分派页面，不接受清单中的执行命令或外部链接。

- 右侧工具入口使用 `"placement": "right"`，保留面板和快捷键。Astra Git 0.1.4 省略该字段，默认位于右侧。未声明导航的旧版沿用原工具入口。
- 左侧整页入口显式使用 `"placement": "left"`，参与用户排序。启动时默认打开第一个可用入口。后续源码插件可使用 `"surface": "project.source"` 和 `"navigation": {"title":"源码","icon":"code","placement":"left"}`。源码包仍需单独接入市场身份、权限和签名校验。

## 源码工作台

Astra 源码使用独立的 astra-source 包和 catalog/source-v1.json，声明 project.source 左侧整页入口。工作台的 TSX 和样式取自 plugins/astra-source/plugin.json 固定的 Astra 提交。执行 `node scripts/package-source.mjs ../Astra` 复算本地包摘要，在宿主审核并固定对应摘要后，运行同步工作流并勾选源码发行。源码包复用宿主编辑器和项目文件接口，安装前需要用户确认。仅允许在宿主内运行已固定完整摘要、同时通过市场和发行验签的官方代码。发布 Git 时保留源码通道记录，反之亦然。

## 网络管理实验通道

见 [网络管理独立实验发行](NETWORK-EXPERIMENTAL.md)。该通道默认关闭，不改变既有正式市场或工作台 preview。
