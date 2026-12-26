"""Run from a clean, built checkout with Python 3.10+, curl and npm ci already done."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import zipfile

ROOT = Path(".local/release")
ROOT.mkdir(parents=True, exist_ok=True)
OUT = ROOT / "artifacts"
OUT.mkdir(exist_ok=True)
LOCK = json.loads(Path("package-lock.json").read_text())
VERSION = LOCK["version"]
EXTENSION_VERSION = json.loads(Path("extension/manifest.json").read_text())["version"]
RUNTIME = "node-v24.24.0-"
CHECKS = {
    "darwin-arm64": "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14",
    "darwin-x64": "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272",
    "linux-x64": "dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937",
    "win-x64": "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc",
}
def fetch(file, url, checksum, alg="sha256"):
    if not file.exists():
        subprocess.run(["curl", "-fsSL", "--retry", "3", url, "-o", str(file)], check=True)
    if hashlib.new(alg, file.read_bytes()).hexdigest() != checksum:
        raise ValueError(f"Checksum mismatch: {file}")


def package(target):
    windows = target == "win-x64"
    name = RUNTIME + target
    archive = ROOT / (name + (".zip" if windows else ".tar.gz"))
    fetch(archive, "https://nodejs.org/dist/v24.24.0/" + archive.name, CHECKS[target])
    stage = ROOT / ("build-" + target) / "SOS-Class"
    if stage.exists():
        shutil.rmtree(stage)
    (stage / "runtime").mkdir(parents=True)
    executable = stage / "runtime" / ("node.exe" if windows else "node")
    with (zipfile.ZipFile(archive) if windows else tarfile.open(archive)) as f:
        for source, dest in [("LICENSE",stage/"runtime/LICENSE"),
                             ("node.exe" if windows else "bin/node",executable)]:
            member = name + "/" + source
            with (f.open(member) if windows else f.extractfile(member)) as stream:
                dest.write_bytes(stream.read())
    executable.chmod(0o755)

    def copy(file, dest=None):
        to = stage / (dest or file)
        to.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, to)
    for file in ["README.md","LICENSE","package.json","tools/README.md","tools/configuration.md","tools/relay.mjs","tools/agent.mjs"]:
        copy(file)
    # Only ship the public, receive-only configuration.
    for name in ("origin", "cert.pem"):
        source = Path("tools/portable/relay-public") / name
        if source.is_symlink() or b"PRIVATE KEY" in source.read_bytes():
            raise ValueError("Invalid public relay configuration")
        copy(source, Path("relay-public") / name)
    copy("tools/sos-class")
    (stage / "tools/sos-class").chmod(0o755)
    for file in ["launch.mjs","START.txt"]:
        copy("tools/portable/"+file, file)
    launcher = "Start.cmd" if windows else "Start.command"
    entry = "Start.sh" if target.startswith("linux") else launcher
    copy("tools/portable/"+launcher, entry)
    (stage / entry).chmod(0o755)
    for mod in ["core","share","context","hybrid","retrieve","exam","chapters","replay","formula","pdfOcr","rerank"]:
        copy("src/"+mod+".ts")
    for f in Path("src/agent").glob("*.ts"):
        copy(f)
    for folder, suffixes in [("server",{".js",".py",".swift",".sh"}),("extension",{".json",".html",".js",".css"})]:
        for f in Path(folder).iterdir():
            if f.suffix in suffixes and not f.is_symlink():
                copy(f)
    for f in Path("dist").rglob("*"):
        if f.is_file() and not f.is_symlink() and not f.name.startswith("."):
            copy(f)
    for module, info in LOCK["packages"].items():
        # Optional server packages are not needed here. In particular, PDF.js
        # can extract text without its Skia canvas renderer. Shipping that
        # unsigned native module triggers macOS Gatekeeper on first launch.
        if not module or info.get("dev") or info.get("optional"):
            continue
        for f in Path(module).rglob("*"):
            if not f.is_file() or f.is_symlink() or f.name.startswith("."):
                continue
            if f.name.lower().startswith(("license","copyright","notice","ofl")):
                copy(f)
                continue
            if Path(module).name in {"react","react-dom","lucide-react","scheduler","katex","commander"}:
                continue
            if module.endswith("/pdfjs-dist") and not (str(f.relative_to(module)).replace("\\","/").startswith(("legacy/build/pdf.","cmaps/","standard_fonts/","wasm/","iccs/")) or f.name=="package.json"):
                continue
            if f.name.endswith((".ts",".map",".md")):
                continue
            copy(f)
    result = OUT / f"SOS-Class-{VERSION}-{target}.zip"
    with zipfile.ZipFile(result,"w",zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for f in sorted(stage.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(stage.parent))
    print(result, result.stat().st_size, flush=True)


def package_extension():
    """Ship the unpacked browser extension separately without duplicating sources."""
    result = OUT / f"SOS-Class-Replay-Extension-{EXTENSION_VERSION}.zip"
    instructions = """SOS Class · 同济回放扩展

1. 完整解压本文件。
2. 在 Chrome 打开 chrome://extensions，开启右上角“开发者模式”。
3. 首次安装点“加载已解压的扩展程序”，选择解压后的 extension 文件夹。
4. 已安装同一文件夹的旧扩展时，用 extension 文件夹覆盖旧文件，再在扩展卡片上点“重新加载”。保留原文件夹可沿用扩展 ID，无需重新配对。
5. 回到 SOS Class 的“回放与录制”，打开同济课程回放，点扩展并选择“连接本课程”。

使用课程同步前，请按 SOS Class 文档将扩展 ID 保存为 ~/.sos-class/extension.json。
扩展只在本机处理获准保存的课程资料，不读取账号密码或导出浏览器 Cookie。
"""
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.writestr("安装说明.txt", instructions)
        for f in sorted(Path("extension").iterdir()):
            if f.is_file() and not f.is_symlink():
                z.write(f, "extension/" + f.name)
    print(result, result.stat().st_size, flush=True)


package_extension()
for target in sys.argv[1:] or CHECKS:
    package(target)
