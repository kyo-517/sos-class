import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  ChevronDown,
  Keyboard,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useStudy } from "./main";
import { nextSpeed, playbackKey, seekTime, speeds } from "./playbackKeys";
import { stamp } from "./replay";
import "./playback.css";

type Options = {
  media: RefObject<HTMLMediaElement | null>;
  source?: string | number;
  enabled: boolean;
  screen: boolean;
  zoomed?: boolean;
  pop?: Window | null;
  duration?: number;
  seek?: (ms: number) => void;
  turn?: (delta: number) => void;
  closeMini?: () => void;
};

export function usePlayback({
  media,
  source,
  enabled,
  screen,
  zoomed,
  pop,
  duration = 0,
  seek,
  turn,
  closeMini,
}: Options) {
  const a = useStudy();
  const root = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [notice, announce] = useState({ label: "", id: 0 });
  const [playing, setPlaying] = useState(false);
  const click = useRef<number | undefined>(undefined);
  const speed = a.state.studio?.speed || 1;

  function feedback(label: string) {
    announce((prev) => ({ label, id: prev.id + 1 }));
  }
  function toggleFull() {
    if (!screen) return;
    if (full) {
      if (document.fullscreenElement === root.current && root.current)
        void document.exitFullscreen().catch(() => {});
    } else {
      // The same element also works as an in-page fallback on mobile browsers.
      void root.current?.requestFullscreen?.().catch(() => {});
    }
    setFull(!full);
  }
  useEffect(() => {
    function changed() {
      setFull(!!root.current && document.fullscreenElement === root.current);
    }
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  useEffect(() => {
    if (!screen) setFull(false);
    return () => window.clearTimeout(click.current);
  }, [source, enabled, screen, pop]);
  useEffect(() => {
    const stage = root.current;
    if (!stage || !full || !playing || zoomed) return;
    let timer: number;
    const wake = () => {
      delete stage.dataset.idle;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (
          stage.querySelector(
            "select:focus, button:focus-visible, input:focus-visible, [aria-expanded=true]",
          ) ||
          (matchMedia("(hover: hover)").matches &&
            stage.querySelector(
              ".slideTools:hover, .slideSwitch:hover, .slideNav:hover, .playbackBar:hover",
            ))
        )
          return;
        stage.dataset.idle = "";
      }, 2800);
    };
    wake();
    const events = [
      "pointermove",
      "pointerdown",
      "pointerleave",
      "focusin",
      "focusout",
    ];
    for (const type of events) stage.addEventListener(type, wake);
    window.addEventListener("keydown", wake);
    return () => {
      delete stage.dataset.idle;
      window.clearTimeout(timer);
      for (const type of events) stage.removeEventListener(type, wake);
      window.removeEventListener("keydown", wake);
    };
  }, [full, playing, zoomed]);
  useLayoutEffect(() => {
    const el = media.current;
    if (!el || source == null || source === "") return;
    el.defaultPlaybackRate = el.playbackRate = speed;
    const sync = () => setPlaying(!el.paused);
    sync();
    el.addEventListener("play", sync);
    el.addEventListener("pause", sync);
    return () => {
      el.removeEventListener("play", sync);
      el.removeEventListener("pause", sync);
    };
  }, [source, media, speed]);

  function toggle() {
    const el = media.current;
    if (!el) return;
    if (el.paused) {
      void el
        .play()
        .then(() => feedback("播放"))
        .catch((error) => {
          if (error.name !== "AbortError") feedback("无法播放，请检查媒体文件");
        });
    } else {
      el.pause();
      feedback("暂停");
    }
  }
  function setSpeed(value: number) {
    const el = media.current;
    if (!el) return;
    el.defaultPlaybackRate = el.playbackRate = value;
    if (speed !== value)
      a.update((s) => ({ ...s, studio: { ...s.studio, speed: value } }));
    feedback(value + "×");
  }
  function mute() {
    const el = media.current;
    if (!el) return;
    if (!el.volume) {
      el.volume = 0.5;
      el.muted = false;
    } else el.muted = !el.muted;
    feedback(el.muted ? "静音" : "音量 " + Math.round(el.volume * 100) + "%");
  }
  function scrub(ms: number) {
    if (seek) seek(ms);
    else if (media.current) media.current.currentTime = ms / 1000;
  }
  function skip(seconds: number) {
    const el = media.current;
    if (!el) return;
    const end = Number.isFinite(el.duration) ? el.duration * 1000 : duration;
    if (!end) return;
    scrub(seekTime(el.currentTime * 1000, seconds * 1000, end));
    feedback((seconds > 0 ? "+" : "−") + Math.abs(seconds) + " 秒");
  }

  useEffect(() => {
    if (
      !enabled ||
      source == null ||
      source === "" ||
      a.modal ||
      (a.drawer && !full && !pop && matchMedia("(max-width: 999px)").matches)
    )
      return;
    function onKey(e: KeyboardEvent) {
      const action = playbackKey(e);
      if (
        !action ||
        (action === "fullscreen" && !screen) ||
        (action === "exit" && !full && !closeMini) ||
        ((action === "previous" || action === "next") && !turn && !full)
      )
        return;
      e.preventDefault();
      if (e.repeat && ["toggle", "fullscreen", "exit", "mute"].includes(action))
        return;
      window.clearTimeout(click.current);
      switch (action) {
        case "toggle":
          toggle();
          break;
        case "back":
          skip(-10);
          break;
        case "forward":
          skip(10);
          break;
        case "mute":
          mute();
          break;
        case "faster":
        case "slower":
          setSpeed(nextSpeed(speed, action === "faster" ? 1 : -1));
          break;
        case "fullscreen":
          toggleFull();
          break;
        case "exit":
          if (full) toggleFull();
          else closeMini?.();
          break;
        case "previous":
        case "next": {
          const delta = action === "previous" ? -1 : 1;
          if (turn) turn(delta);
          else skip(delta * 5);
        }
      }
    }
    const host = pop || window;
    host.addEventListener("keydown", onKey);
    return () => host.removeEventListener("keydown", onKey);
  });

  const surface = {
    "data-play-surface": "",
    role: "button",
    tabIndex: 0,
    "aria-label": playing ? "暂停回放" : "播放回放",
    "aria-keyshortcuts": "Space K",
    onClick(e: React.MouseEvent) {
      window.clearTimeout(click.current);
      if (
        e.detail > 1 ||
        e.currentTarget.ownerDocument.getSelection()?.isCollapsed === false
      )
        return;
      if (!screen || !e.detail) toggle();
      else click.current = window.setTimeout(toggle, 240);
    },
    onDoubleClick() {
      window.clearTimeout(click.current);
      if (screen) toggleFull();
    },
  };
  const indicator = notice.label && (
    <span className="playFeedback" role="status" key={notice.id}>
      {notice.label === "播放" ? (
        <Play fill="currentColor" />
      ) : notice.label === "暂停" ? (
        <Pause fill="currentColor" />
      ) : null}
      {notice.label}
    </span>
  );
  const bar = (
    <PlaybackBar
      {...{
        media,
        source,
        duration,
        playing,
        speed,
        full,
        toggle,
        mute,
        scrub,
        skip,
        setSpeed,
      }}
      video={typeof source === "string" && screen}
      toggleFull={screen ? toggleFull : undefined}
    />
  );
  return { root, full, bar, surface, indicator, toggle, setSpeed };
}

type BarProps = Pick<Options, "media" | "source"> & {
  duration: number;
  playing: boolean;
  full: boolean;
  speed: number;
  video: boolean;
  toggle: () => void;
  mute: () => void;
  toggleFull?: () => void;
  scrub: (ms: number) => void;
  skip: (seconds: number) => void;
  setSpeed: (rate: number) => void;
};

function PlaybackBar({
  media,
  source,
  duration,
  playing,
  speed,
  full,
  video,
  toggle,
  mute,
  toggleFull,
  scrub,
  skip,
  setSpeed,
}: BarProps) {
  const [time, tick] = useState(0);
  const [length, setLength] = useState(duration);
  const [volume, setVolume] = useState(1);
  const [help, showHelp] = useState(false);
  const [preview, setPreview] = useState<number>();
  const pointer = useRef(false);
  useLayoutEffect(() => {
    const el = media.current;
    if (!el) return;
    const sync = () => {
      tick(Math.round(el.currentTime * 1000));
      setLength(
        Number.isFinite(el.duration)
          ? Math.round(el.duration * 1000)
          : duration,
      );
      setVolume(el.muted ? 0 : el.volume);
    };
    sync();
    const events = [
      "durationchange",
      "seeking",
      "timeupdate",
      "volumechange",
      "emptied",
    ];
    for (const type of events) el.addEventListener(type, sync);
    return () => {
      for (const type of events) el.removeEventListener(type, sync);
    };
  }, [media, source, duration]);
  const clock = (ms: number) => stamp(ms).slice(length >= 3600000 ? 0 : 3, 8);
  const quiet = volume === 0;
  const playLabel = playing ? "暂停" : "播放";
  const canFloat = video && document.pictureInPictureEnabled && !full;
  return (
    <div
      className="playbackBar"
      role="group"
      aria-label="回放控制"
      onClick={(e) => {
        if (e.detail && !(e.target as Element).closest(".keyHelp"))
          (e.target as Element).closest("button")?.blur();
      }}
    >
      <div className="seekRail">
        <input
          className="playTimeline"
          type="range"
          min="0"
          max={length}
          step={100}
          value={Math.min(time, length)}
          disabled={!length}
          aria-label="回放进度"
          data-media-slider=""
          aria-valuetext={clock(time) + " / " + clock(length)}
          onChange={(e) => scrub(+e.target.value)}
          onPointerMove={(e) => {
            const { left, width } = e.currentTarget.getBoundingClientRect();
            setPreview(Math.min(1, Math.max(0, (e.clientX - left) / width)));
          }}
          onPointerLeave={() => setPreview(undefined)}
        />
        {preview != null && (
          <span
            aria-hidden
            style={{ left: `clamp(42px, ${preview * 100}%, 100% - 42px)` }}
          >
            {clock(length * preview)}
          </span>
        )}
      </div>
      <div className="playTools">
        <button
          className="playMain"
          onClick={toggle}
          title={playLabel + "（空格 / K）"}
          aria-label={playLabel}
        >
          {playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
        {[-10, 10].map((s) => (
          <button
            className="playSkip"
            key={s}
            onClick={() => skip(s)}
            title={s < 0 ? "后退 10 秒（J）" : "前进 10 秒（L）"}
            aria-label={s < 0 ? "后退 10 秒" : "前进 10 秒"}
          >
            {s < 0 ? <RotateCcw /> : <RotateCw />}
            <span>10</span>
          </button>
        ))}
        <time>
          {clock(time)}
          <span> / {clock(length)}</span>
        </time>
        <button
          title={(quiet ? "取消静音" : "静音") + "（M）"}
          aria-label={quiet ? "取消静音" : "静音"}
          onClick={mute}
        >
          {quiet ? <VolumeX /> : volume > 0.5 ? <Volume2 /> : <Volume1 />}
        </button>
        <input
          className="playVolume"
          type="range"
          aria-label="音量"
          data-media-slider=""
          min="0"
          max="1"
          step="0.05"
          value={volume}
          aria-valuetext={Math.round(volume * 100) + "%"}
          onChange={(e) => {
            if (!media.current) return;
            media.current.muted = false;
            media.current.volume = +e.target.value;
          }}
        />
        <div className="keyHelp">
          <button
            title="播放快捷键"
            aria-label="播放快捷键"
            aria-expanded={help}
            onClick={() => showHelp(!help)}
            onBlur={() => showHelp(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && help) {
                e.preventDefault();
                showHelp(false);
              }
            }}
          >
            <Keyboard />
          </button>
          {help && (
            <div className="playKeys">
              <span>播放 / 暂停</span>
              <kbd>空格 / K</kbd>
              <span>后退 / 前进 10 秒</span>
              <kbd>J / L</kbd>
              <span>减速 / 加速</span>
              <kbd>[ / ]</kbd>
              <span>静音</span>
              <kbd>M</kbd>
              {toggleFull && (
                <>
                  <span>全屏</span>
                  <kbd>F</kbd>
                </>
              )}
            </div>
          )}
        </div>
        <label className="playSpeed" title="播放速度（[ / ]）">
          <select
            aria-label="播放速度"
            value={speed}
            onPointerDown={() => (pointer.current = true)}
            onKeyDown={() => (pointer.current = false)}
            onChange={(e) => {
              setSpeed(+e.target.value);
              if (pointer.current) e.currentTarget.blur();
            }}
          >
            {speeds.map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
        {canFloat && (
          <button
            title="画中画"
            onClick={() => {
              const el = media.current as HTMLVideoElement;
              const request =
                document.pictureInPictureElement === el
                  ? document.exitPictureInPicture()
                  : el.requestPictureInPicture();
              void request.catch(() => {});
            }}
          >
            <PictureInPicture2 />
          </button>
        )}
        {toggleFull && (
          <button
            onClick={toggleFull}
            title={full ? "退出全屏" : "全屏播放"}
            aria-label={full ? "退出全屏" : "全屏播放"}
            aria-keyshortcuts="F"
          >
            {full ? <Minimize /> : <Maximize />}
          </button>
        )}
      </div>
    </div>
  );
}
