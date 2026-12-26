"""Stage only pinned model files, licenses, native tools and Node dependencies."""
import base64
import hashlib
import json
from pathlib import Path
import shutil
import tarfile

root = Path(".local/release")
media = root / "media"
licenses = root / "licenses"
modules = Path("tools/portable/components/node_modules")
models = {
    "sensevoice/model.int8.onnx":"c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
    "sensevoice/tokens.txt":"f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc",
    "bge/model_quantized.onnx":"15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc",
    "bge/tokenizer.json":"48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26",
}
notices = {
    "FunASR": ("modelscope/FunASR/main/MODEL_LICENSE","31cd43b90a6deee4effd002a4f76f5d591e5b3903992472858b97836acc9d1e5"),
    "BGE": ("FlagOpen/FlagEmbedding/master/LICENSE","587a673933425dbc36ec61268d3b954051b2d3ef3c9b322ede357976055ffdd5"),
    "Sherpa": ("k2-fsa/sherpa-onnx/master/LICENSE","cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"),
    "OCR": ("tesseract-ocr/tessdata_fast/main/LICENSE","cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"),
    "ORT": ("microsoft/onnxruntime/v1.22.0/LICENSE","2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c"),
    "ORT-Notices": ("microsoft/onnxruntime/v1.22.0/ThirdPartyNotices.txt","e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc"),
}

def install_native(stage, name, lock, fetch):
    info = lock["packages"]["node_modules/" + name]
    algo, digest = info["integrity"].split("-", 1)
    archive = media / (name.replace("/", "-") + ".tgz")
    fetch(archive, info["resolved"], base64.b64decode(digest).hex(), algo)
    dest = stage / "node_modules" / name
    with tarfile.open(archive) as files:
        for f in files:
            parts = Path(f.name).parts
            if not f.isfile() or parts[0] != "package" or ".." in parts:
                continue
            target = dest.joinpath(*parts[1:])
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(files.extractfile(f).read())
            target.chmod(f.mode & 0o755)

def install(stage, target, lock, fetch):
    def copy(src, dest, executable=False):
        if src.is_symlink() or not src.is_file():
            raise ValueError("Missing or linked input: " + str(src))
        out = stage / dest
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, out)
        out.chmod(0o755 if executable else 0o644)
    for name, digest in models.items():
        file = Path(".local") / name
        if hashlib.sha256(file.read_bytes()).hexdigest() != digest:
            raise ValueError("Unexpected model: " + name)
        copy(file, file)
    licenses.mkdir(exist_ok=True)
    for name, (url, digest) in notices.items():
        path = licenses / (name + ".txt")
        fetch(path, "https://raw.githubusercontent.com/" + url, digest)
        copy(path, "licenses/" + path.name)
    copy(Path("tools/portable/COMPONENTS.md"), "licenses/COMPONENTS.md")
    copy(media / "ffmpeg-7.1.3/COPYING.LGPLv2.1", "licenses/FFmpeg.txt")
    copy(Path("tools/portable/build-ffmpeg.sh"), "licenses/build-ffmpeg.sh")
    binary = "ffmpeg.exe" if target == "win-x64" else "ffmpeg"
    folder = media / target
    config = (folder / "config_components.h").read_text()
    if "#define CONFIG_PCM_F32LE_MUXER 1" not in config or "#define CONFIG_GPL 1" in (folder / "config.h").read_text():
        raise ValueError("Check FFmpeg configuration")
    copy(folder / binary, "runtime/" + binary, True)
    for name in ["sherpa-onnx-node","sherpa-onnx-" + target]:
        install_native(stage, name, lock, fetch)
    apple = target.startswith("darwin")
    if apple:
        for tool in ["media", "vision", "book", "timetable"]:
            copy(folder / tool, ".local/" + tool, True)
    else:
        platform = {"linux-x64":"linux-x64-gnu", "win-x64":"win32-x64-msvc"}[target]
        for name in ["@napi-rs/canvas","@napi-rs/canvas-" + platform]:
            install_native(stage, name, lock, fetch)
        for lang in ["chi_sim","eng"]:
            name = lang + ".traineddata.gz"
            copy(modules / "@tesseract.js-data" / lang / "4.0.0_best_int" / name, "runtime/ocr/" + name)
    packages = json.loads((modules.parent / "package-lock.json").read_text())["packages"]
    for key, info in packages.items():
        if not key or "@tesseract.js-data" in key or key.startswith("node_modules/@types/"):
            continue
        folder = modules.parent / key
        name = folder.name
        if apple and name in ("tesseract.js", "tesseract.js-core", "jpeg-js"):
            continue
        if not folder.exists() or json.loads((folder/"package.json").read_text())["version"] != info["version"]:
            raise ValueError("Run npm ci in tools/portable/components")
        for f in folder.rglob("*"):
            if not f.is_file() or f.is_symlink() or f.name.startswith("."):
                continue
            rel = f.relative_to(folder)
            if "node_modules" in rel.parts or f.name.endswith((".map",".ts")):
                continue
            if not f.name.lower().startswith(("license", "copyright", "notice", "package.json")):
                if name == "onnxruntime-web" and f.name not in (
                    "ort.node.min.mjs","ort.node.min.js","ort-wasm-simd-threaded.mjs","ort-wasm-simd-threaded.wasm"
                ):
                    continue
                if name == "tesseract.js-core" and f.name.endswith(".wasm.js"):
                    continue
                if name == "tesseract.js" and rel.parts[0] != "src":
                    continue
                if f.suffix not in (".wasm",".js",".json",".mjs",".cjs"):
                    continue
            copy(f, Path(key) / rel)
