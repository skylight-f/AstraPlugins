# Astra 官方插件市场

Astra 客户端通过 Git 市场读取根目录 marketplace.json。当前清单为空，登记工具位不等于上架。工作台插件使用单独的发行目录，旧客户端不加载工作台包。

## 提审

1. 在 catalog/official.json 登记插件 ID、源码仓库及唯一工具位。由市场维护者审核身份和权限。
2. 从插件仓库构建发行包。按 schemas/catalog.json 将发行描述追加到 plugins/插件名/versions/版本.json。已发行记录不覆盖，不提交安装包、密钥或用户数据。
3. 在 catalog/channels/preview.json 设置插件 ID 对应的版本字符串。在真实宿主验收后，单独提审 stable.json，沿用同一份发行记录。
4. 撤回时向 catalog/revoked.json 追加 id、version、sha256 和 reason，同时移除或回退相关通道指针。

## 校验

使用 Python 3.12 和 jsonschema 4.23.0 运行 `python3 scripts/validate.py`。当前工作流只检查结构、身份绑定、路径、版本引用和撤回状态，不执行发布。正式上架还需要签名验证、制品回读和受保护的发布环境。
