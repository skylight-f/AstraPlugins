"""将固定提交的 Git 服务与桌面文件助手打成宿主构建依赖，不随插件下载执行。"""
import io
import json
import posixpath
import re
import subprocess
import sys
import tarfile
from pathlib import Path

source = Path(sys.argv[1]).resolve()


def run(*args):
    return subprocess.check_output(args, cwd=source, text=True).strip()


if run("git", "status", "--porcelain") or run("git", "rev-parse", "HEAD") != run("git", "rev-parse", "origin/main"):
    raise ValueError("需要同步的 AstraGit main")
version = json.loads((source / "package.json").read_text())["version"] + "-host.1"
subprocess.run(["pnpm", "-r", "--filter", "./packages/**", "build"], cwd=source, check=True)
subprocess.run(["pnpm", "--filter", "@astragit/desktop", "exec", "tsc", "-p", "tsconfig.main.json", "--declaration", "--declarationMap", "false"], cwd=source, check=True)
Path("dist").mkdir(exist_ok=True)
with tarfile.open(f"dist/workbench-host-{version}.tgz", "w:gz") as archive:
    def add(path, data, mode=0o644):
        info = tarfile.TarInfo("package/" + path)
        info.size = len(data)
        info.mode = mode
        archive.addfile(info, io.BytesIO(data))

    manifest = {
        "name": "@astragit/workbench-host", "version": version, "type": "module",
        "main": "index.js", "types": "index.d.ts", "license": "Apache-2.0",
        "gitHead": run("git", "rev-parse", "HEAD"), "dependencies": {},
    }
    modules = ["git-server", "git-core", "storage", "shared", "ai-runtime"]
    helpers = ["archiveFileAccess", "patchFileAccess", "repositoryFileLauncher"]
    files = []
    for name in modules:
        root = source / "packages" / name
        for dep, spec in json.loads((root / "package.json").read_text())["dependencies"].items():
            if not dep.startswith("@astragit/"):
                manifest["dependencies"][dep] = spec
        files.extend((root / "dist").rglob("*"))
    for name in helpers:
        files.extend((source / "apps/desktop/dist/main").glob(name + ".*"))
    for file in sorted(files):
        if not file.is_file() or not file.name.endswith((".js", ".d.ts", ".json")):
            continue
        path = file.relative_to(source).as_posix()
        def relative(match):
            target = "packages/" + match[1] + "/dist/index.js"
            return "./" + posixpath.relpath(target, posixpath.dirname(path))
        text = re.sub(r"@astragit/(shared|git-core|ai-runtime|storage)(?=['\"])", relative, file.read_text())
        add(path, text.encode())
    exports = ["packages/git-server/dist/index"] + ["apps/desktop/dist/main/" + name for name in helpers]
    for ext in ("js", "d.ts"):
        add("index." + ext, "".join(f"export * from './{file}.js';\n" for file in exports).encode())
    for file in (source / "vendor/git-flow-avh").iterdir():
        add("vendor/git-flow-avh/" + file.name, file.read_bytes(), file.stat().st_mode & 0o777)
    add("LICENSE", (source / "LICENSE").read_bytes())
    add("package.json", json.dumps(manifest).encode())
