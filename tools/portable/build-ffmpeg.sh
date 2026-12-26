#!/bin/bash
# Run on Apple silicon with Xcode command line tools and Zig 0.14.1.
# No patches, third-party codecs, network input or GPL components.
set -eu
target=$1
mkdir -p ".local/release/media/$target"
cd .local/release/media
if [ ! -f ffmpeg-7.1.3.tar.xz ]; then
  curl -fLS --retry 3 https://ffmpeg.org/releases/ffmpeg-7.1.3.tar.xz -o ffmpeg-7.1.3.tar.xz
fi
echo 'f0bf043299db9e3caacb435a712fc541fbb07df613c4b893e8b77e67baf3adbe  ffmpeg-7.1.3.tar.xz' | shasum -a 256 -c -
if [ ! -d ffmpeg-7.1.3 ]; then tar xf ffmpeg-7.1.3.tar.xz; fi
cd "$target"
case "$target" in
  darwin-arm64) arch=aarch64; os=darwin; compiler="clang -target arm64-apple-macos12"; extra=(--ar=ar --ranlib=ranlib) ;;
  darwin-x64) arch=x86_64; os=darwin; compiler="clang -target x86_64-apple-macos12"; extra=(--ar=ar --ranlib=ranlib) ;;
  linux-x64|win-x64)
    arch=x86_64
    if [ "$target" = linux-x64 ]; then os=linux; triple=x86_64-linux-gnu.2.28
    else os=mingw32; triple=x86_64-windows-gnu; fi
    compiler="zig cc -target $triple"
    if [ "$os" = mingw32 ]; then
      cat > zig-win <<'EOF'
#!/bin/bash
args=()
for arg in "$@"; do
  case "$arg" in
    -Wl,--pic-executable*|-Wl,--image-base*|-Wl,-rpath-link*) ;;
    *) args+=("$arg") ;;
  esac
done
exec zig cc -target x86_64-windows-gnu "${args[@]}"
EOF
      chmod +x zig-win
      compiler=./zig-win
    fi
    extra=(--ar="zig ar" --ranlib="zig ranlib" --nm=nm --disable-inline-asm)
    ;;
  *) exit 2 ;;
esac
if [ ! -f ffbuild/config.mak ] || ! grep -q "^#define CONFIG_PCM_F32LE_MUXER 1" config_components.h; then
  ../ffmpeg-7.1.3/configure --enable-cross-compile --arch="$arch" --target-os="$os" \
    --cc="$compiler" "${extra[@]}" --disable-asm --disable-debug --disable-stripping \
    --disable-doc --disable-network --disable-autodetect --disable-everything \
    --disable-avdevice --disable-postproc --disable-ffplay --disable-ffprobe \
    --enable-ffmpeg --enable-protocol=file,pipe \
    --enable-demuxer=mov,matroska,mpegts,mp3,wav,aac,aiff,flac,ogg \
    --enable-muxer=mp4,ipod,pcm_f32le,image2pipe,null \
    --enable-parser=h264,hevc,vp9,aac,aac_latm,mpegaudio,mpeg4video,mpegvideo,opus,flac \
    --enable-decoder=h264,hevc,vp9,mpeg4,mpeg2video,mjpeg,aac,aac_latm,mp3,mp3float,mp2,alac,opus,flac,vorbis,pcm_s16le,pcm_s24le,pcm_s16be,pcm_f32le \
    --enable-encoder=aac,pcm_f32le,mjpeg,wrapped_avframe \
    --enable-bsf=aac_adtstoasc,h264_mp4toannexb,hevc_mp4toannexb \
    --enable-filter=scale,fps,aresample,aformat,format,trim,atrim,anull,null,transpose,rotate,hflip,vflip
fi
# Zig exposes the legacy glibc symbol but does not ship sys/sysctl.h.
if [ "$target" = linux-x64 ]; then
  sed -i.bak 's/^#define HAVE_SYSCTL 1$/#define HAVE_SYSCTL 0/' config.h
fi
make -j"${JOBS:-5}" V=0
if [ "$target" = linux-x64 ]; then
  make -W fftools/ffmpeg.o LD="zig cc -target x86_64-linux-gnu.2.28 -s" ffmpeg
fi
