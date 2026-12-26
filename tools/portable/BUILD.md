# Building portable releases

Use an Apple silicon Mac with Xcode command line tools, Node 24, npm, Python 3.10 or later, curl and Zig 0.14.1 on PATH. Run from the root of a clean checkout.

1. Run `npm ci`, `npm ci --prefix tools/portable/components --ignore-scripts`, `npm test` and `npm run build`.
2. Run `bash server/install-speech.sh` and `bash server/install-vectors.sh` to fetch the four checksum-pinned model files. The Python virtual environment is excluded from releases.
3. Run `bash tools/portable/build-apple.sh` to compile the macOS tools, then `for t in darwin-arm64 darwin-x64 linux-x64 win-x64; do bash tools/portable/build-ffmpeg.sh "$t" || exit 1; done`. The script builds standalone FFmpeg from the unmodified source archive. Remove previous build directories before changing build options.
4. Run `python3 tools/portable/pack.py`. Test the unpacked archives outside the checkout with an empty STUDY_HOME. Publish the four application ZIPs and the extension ZIP from `.local/release/artifacts`, the corresponding `.local/release/media/ffmpeg-7.1.3.tar.xz` and SHA256SUMS.txt. Do not include other contents of .local.

The source archive, build script and component notices allow rebuilding and replacing the bundled FFmpeg executable. Model terms are listed in COMPONENTS.md and shipped with each application.
