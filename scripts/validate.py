"""校验官方目录、发行记录与通道指针。此阶段不发布任何产物。"""
import json
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


schema = read("schemas/catalog.json")
Draft202012Validator.check_schema(schema)
records = {p.relative_to(ROOT): read(p) for p in sorted(ROOT.glob("plugins/*/versions/*.json"))}
catalog = {
    "marketplace": read("marketplace.json"),
    "official": read("catalog/official.json"),
    "revoked": read("catalog/revoked.json"),
    "releases": list(records.values()),
    **{key: read(f"catalog/channels/{key}.json") for key in ("stable", "preview")},
}
Draft202012Validator(schema).validate(catalog)
owners = catalog["official"]
legacy_names = [item["name"] for item in catalog["marketplace"]["plugins"]]
if len(set(legacy_names)) != len(legacy_names) or set(legacy_names).intersection(owners):
    raise ValueError("旧版清单中存在重名插件或占用了工作台插件身份")
if len({entry["surface"] for entry in owners.values()}) != len(owners):
    raise ValueError("工具位重复注册")
for path, release in records.items():
    name, version = release["id"], release["version"]
    if path != Path(f"plugins/{name}/versions/{version}.json"):
        raise ValueError(f"发行记录路径不匹配 {path}")
    if name not in owners or any(release[k] != v for k, v in owners[name].items()):
        raise ValueError(f"未经登记的发行身份 {name}")
    if release["artifact"]["path"] != f"/v1/plugins/{name}/{version}/{name}-{version}.astraplugin":
        raise ValueError(f"下载路径与版本不匹配 {path}")
for channel in ("preview", "stable"):
    for name, version in catalog[channel].items():
        path = Path(f"plugins/{name}/versions/{version}.json")
        if path not in records:
            raise ValueError(f"{channel} 缺少发行记录 {path}")
        if any((r["id"], r["version"]) == (name, version) or
               r["sha256"] == records[path]["artifact"]["sha256"] for r in catalog["revoked"]):
            raise ValueError(f"{channel} 引用了已撤回版本 {path}")
print(f"目录有效，共 {len(owners)} 个登记插件，{len(records)} 条发行记录")
