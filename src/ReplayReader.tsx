import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ExternalLink, Film, ListVideo } from "lucide-react";
import { api, type Item } from "./core";
import { useStudy } from "./main";
import { readTime, replayLink } from "./replay";
import {
  atTime,
  captionLines,
  lessonVisuals,
  visualAt,
} from "./replayTimeline";
import { usePlayback } from "./Playback";
import { StudioTranscript } from "./StudioTranscript";
import "./replayReader.css";

type Lines = ReturnType<typeof captionLines>;

function useCaptionLines(space: string, base?: string) {
  const [loaded, setLoaded] = useState<{ url: string; rows: Lines }>();
  const url =
    base && "lesson?space=" + space + "&base=" + encodeURIComponent(base);
  useEffect(() => {
    if (!url) return;
    let active = true;
    api(url)
      .then(({ details }) => {
        if (active && Array.isArray(details?.cues))
          setLoaded({ url, rows: captionLines(details.cues) });
      })
      .catch(() => {
        // Older or incomplete archives still have the chapter transcript.
      });
    return () => {
      active = false;
    };
  }, [url]);
  return loaded?.url === url ? loaded?.rows : undefined;
}

// Follow the media independently of slide changes, even while annotating.
function ReplayCaptions({
  media,
  src,
  rows,
  play,
  full,
}: {
  media: RefObject<HTMLMediaElement | null>;
  src: string;
  rows: Lines;
  play: (ms: number) => void;
  full: boolean;
}) {
  const [index, setIndex] = useState(-1);
  const [speaking, setSpeaking] = useState(false);
  useLayoutEffect(() => {
    const el = media.current;
    if (!el) return;
    const sync = () => {
      const ms = Math.round(el.currentTime * 1000);
      const line = atTime(rows, ms);
      setIndex(line?.index ?? -1);
      // Bridge short pauses without keeping a sentence lit through a break.
      setSpeaking(line?.end == null || ms < line.end + 1000);
    };
    sync();
    el.addEventListener("timeupdate", sync);
    el.addEventListener("seeking", sync);
    return () => {
      el.removeEventListener("timeupdate", sync);
      el.removeEventListener("seeking", sync);
    };
  }, [media, src, rows]);
  if (full)
    return <div className="slideSubtitle">{speaking && rows[index]?.text}</div>;
  return (
    <section className="replayCaptions" aria-label="课堂字幕">
      <StudioTranscript
        rows={rows}
        index={index}
        speaking={speaking}
        play={play}
      />
    </section>
  );
}

export function useReplayReader(x: Item | undefined, drawing: boolean) {
  const a = useStudy();
  const d = x?.d;
  const lesson = d?.ext === "lesson";
  const media = useRef<HTMLMediaElement | null>(null);
  const [following, setFollowing] = useState(true);
  const [file, setFile] = useState<{ id: string; url: string }>();
  const [error, fail] = useState("");
  const [clock, tick] = useState(0);
  const [broken, unavailable] = useState("");
  const local = d && file?.id === d.id ? file : undefined;
  const recording = d?.recording
    ? "/api/recording?space=" + a.id + "&id=" + d.id
    : d?.studioAudio
      ? "/api/studio/asset?space=" +
        a.id +
        "&key=" +
        encodeURIComponent(d.studioAudio)
      : "";
  const src = local?.url || recording;
  const rows = useCaptionLines(
    a.id,
    lesson && src && d.subtitled ? d.base : undefined,
  );
  const video = !!local || ["mp4", "mov", "m4v"].includes(d?.mediaExt || "");
  const player = usePlayback({
    media,
    source: src,
    enabled: !!lesson && !drawing,
    screen: !!lesson && !!src && video,
  });
  const timeline = useMemo(
    () => (lesson ? lessonVisuals(d, a.docs, a.all) : undefined),
    // The timeline follows document revisions, not reading progress. Rebuilding
    // the subtitle index at every page boundary would interrupt playback.
    [d, a.docs, a.state.marks],
  );
  const requested = useRef(0);
  const live = useRef(0);
  const follow = following && !drawing;
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url);
    },
    [file],
  );
  useLayoutEffect(() => {
    if (!lesson) return;
    live.current = requested.current = a.cueTime ?? readTime(x?.stamp || "0");
    tick(live.current);
    setFollowing(true);
    if (file && file.id !== d.id) setFile(undefined);
    const el = media.current;
    if (el && el.readyState >= 1) el.currentTime = live.current / 1000;
  }, [d?.id, a.seek]);
  useLayoutEffect(() => {
    requested.current = live.current;
    fail("");
  }, [src]);
  function update(ms: number, save = false, force = false) {
    if (!d || !timeline || !Number.isFinite(ms) || ms < 0) return;
    live.current = ms;
    if (!follow && !force) return;
    a.playhead.current = { id: d.id, ms };
    const i =
      atTime(timeline.entries, ms)?.index ?? timeline.entries[0]?.index ?? 0;
    if (i !== x?.i || save) a.followRecording(d, i, ms);
    if (
      i !== x?.i ||
      save ||
      force ||
      atTime(timeline.frames, ms) !== atTime(timeline.frames, clock)
    )
      tick(ms);
  }
  useEffect(() => {
    if (follow && media.current?.readyState) update(live.current, false, true);
  }, [follow]);
  function turn(index: number) {
    if (!d || !d.pages[index]) return;
    if (!src || !timeline) return a.open(d, index);
    const ms = readTime(d.pages[index].stamp || "0");
    if (follow) {
      requested.current = live.current = ms;
      if (media.current) media.current.currentTime = ms / 1000;
      a.playhead.current = { id: d.id, ms };
    } else a.playhead.current = null;
    tick(ms);
    a.followRecording(d, index, ms);
  }
  if (!lesson || !timeline || !x) return { turn };
  const displayTime = src ? clock : (a.cueTime ?? readTime(x.stamp || "0"));
  const visual = visualAt(d, timeline, x.i, displayTime);
  const capture = src ? visual.image : x.image || visual.image;
  const image = capture !== broken ? capture : undefined;
  const anchor = visual.anchor;
  const source = anchor?.page;
  const Player = video ? "video" : "audio";
  const room = replayLink(d.room, displayTime);
  const captions = rows?.length ? (
    <ReplayCaptions
      key={d.id}
      media={media}
      src={src}
      rows={rows}
      full={player.full}
      play={(ms) => {
        const el = media.current;
        if (!el) return;
        requested.current = ms;
        el.currentTime = ms / 1000;
        if (el.paused) el.play().catch(() => fail("请点击播放器继续播放。"));
      }}
    />
  ) : null;
  const controls = (
    <section className="replayReader" aria-label="课堂回放">
      {src && (
        <div
          ref={player.root}
          className={"readerMedia" + (player.full ? " full" : "")}
        >
          <div className="playScreen" {...(video ? player.surface : {})}>
            <Player
              ref={(el) => {
                media.current = el;
              }}
              key={src}
              src={src}
              aria-label="老师讲解"
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                if (requested.current > 0)
                  e.currentTarget.currentTime = requested.current / 1000;
                else update(0);
              }}
              onTimeUpdate={(e) =>
                update(Math.round(e.currentTarget.currentTime * 1000))
              }
              onSeeked={(e) =>
                update(Math.round(e.currentTarget.currentTime * 1000), true)
              }
              onPause={(e) => {
                if (e.currentTarget.readyState)
                  update(Math.round(e.currentTarget.currentTime * 1000), true);
              }}
              onError={() =>
                fail(
                  "无法播放这份媒体，请检查文件是否还在，或选择浏览器支持的视频。",
                )
              }
            />
            {video && player.indicator}
          </div>
          {player.full && captions}
          {player.bar}
        </div>
      )}
      <div className="replayControls">
        {d.track && (
          <button
            className="replayPage"
            onClick={() =>
              a.studio({
                track: d.track,
                tab: "原声",
                time: live.current,
                resume: {
                  browse: { source: "frames" },
                  filter: d.track!,
                  playing: media.current?.paused === false,
                },
              })
            }
          >
            课堂复习库
          </button>
        )}
        {src && (
          <label className="replayFollow">
            <input
              type="checkbox"
              checked={follow}
              disabled={drawing}
              onChange={(e) => {
                setFollowing(e.target.checked);
              }}
            />
            跟随播放翻页
          </label>
        )}
        {src && !follow && (
          <small>
            {drawing ? "标注时暂停跟随" : "自由翻页中，勾选后回到正在讲的内容"}
          </small>
        )}
        {(image || source) && (
          <span>
            {image
              ? "课堂截图"
              : anchor?.index !== x.i
                ? "沿用上一张课件"
                : anchor.estimated
                  ? "字幕匹配"
                  : "关联课件"}
          </span>
        )}
        {!image && source && (
          <button
            className="replayPage"
            onClick={() => a.jump(source)}
            title={source.d.name}
          >
            {source.d.name} · 第 {source.i + 1} 页
          </button>
        )}
        <div className="replayMovies">
          {room && (
            <a
              href={room}
              target="_blank"
              rel="noreferrer"
              title="在学校网站打开本节回放，可能需要登录或校园网"
              onClick={(e) => {
                e.currentTarget.href = replayLink(
                  d.room,
                  src ? live.current : displayTime,
                )!;
              }}
            >
              <ExternalLink size={14} />
              打开完整回放
            </a>
          )}
          <details>
            <summary>
              <Film size={15} />
              {local ? "已选本地视频" : room ? "本地视频" : "找回完整视频"}
            </summary>
            <div>
              {!room && (
                <p>
                  本节没有保存原回放链接。可在
                  <a
                    href="https://look.tongji.edu.cn/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    同济回放平台
                  </a>
                  按课程和日期查找「{d.name}」。
                </p>
              )}
              <p>
                如果平台允许下载，选择同一节从头开始的完整视频，即可按当前进度播放并跟随课件。文件仅本次使用，不上传。
              </p>
              <label>
                <ListVideo size={15} />
                选择本地视频
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setFile({ id: d.id, url: URL.createObjectURL(f) });
                      e.target.value = "";
                    }
                  }}
                />
              </label>
              {local && (
                <button onClick={() => setFile(undefined)}>
                  {recording ? "切回原录音" : "关闭本地视频"}
                </button>
              )}
            </div>
          </details>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
  return {
    controls,
    captions: player.full ? null : captions,
    turn,
    full: player.full,
    toggle: src && !drawing ? player.toggle : undefined,
    image,
    source,
    imageError: () => unavailable(image || ""),
  };
}
