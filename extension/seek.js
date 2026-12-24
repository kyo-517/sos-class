// Deep links only seek. They never request new data from SOS Class.
(() => {
  const target = location.hash.match(/^#sos-time=(\d{1,5})$/);
  if (!target || location.pathname !== "/livingroom") return;
  let n = 0;
  const timer = setInterval(() => {
    const media = [...document.querySelectorAll("video")].filter(
      (v) =>
        v.currentSrc &&
        v.duration > Number(target[1]) &&
        Number.isFinite(v.duration),
    );
    if (media.length) {
      for (const v of media) v.currentTime = Number(target[1]);
      clearInterval(timer);
    } else if (++n >= 180) clearInterval(timer);
  }, 500);
})();
