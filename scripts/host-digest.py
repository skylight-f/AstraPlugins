"""直接从发行包复算可执行内容摘要，忽略归档顺序、时间和发行版本。"""
import hashlib
import json
import sys
import tarfile

files = {}
with tarfile.open(fileobj=sys.stdin.buffer, mode="r|gz") as archive:
    total = 0
    for member in archive:
        total += member.size
        if (not member.isfile() or not member.name.startswith("package/") or ".." in member.name.split("/")
                or member.name in files or total > 64 * 1024 * 1024):
            raise ValueError("宿主依赖归档无效")
        files[member.name] = (member.mode, archive.extractfile(member).read())

mode, data = files["package/package.json"]
manifest = json.loads(data)
if manifest["name"] != "@astragit/workbench-host" or manifest["gitHead"] != sys.argv[1] or manifest["version"] != sys.argv[2] + "-host.1":
    raise ValueError("宿主依赖发行身份不匹配")
del manifest["gitHead"], manifest["version"]
files["package/package.json"] = mode, json.dumps(manifest, sort_keys=True).encode()
digest = hashlib.sha256()
for name, (mode, data) in sorted(files.items()):
    digest.update(json.dumps([name, mode, len(data)]).encode())
    digest.update(data)
print(digest.hexdigest())
