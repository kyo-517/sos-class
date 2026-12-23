// Layered vector landscape. Fixed seed keeps the treeline steady on every render.
export default function Scene() {
  let seed = 217;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function trees(
    x: number,
    y: number,
    end: number,
    slope: number,
    h: number,
    color: string,
  ) {
    return (
      <g fill={color}>
        {Array.from({ length: Math.floor((end - x) / 4) }, (_, i) => {
          let n = i * 4,
            k = ((0.18 + random() * 0.85) * h) / 48;
          return (
            <use
              key={i}
              href="#pine"
              transform={`translate(${x + n} ${y + n * slope + 4 * random()}) scale(${k})`}
            />
          );
        })}
      </g>
    );
  }
  return (
    <svg
      className="scene"
      viewBox="0 0 600 300"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="sky" x2=".65" y2="1">
          <stop stopColor="#9cbafa" />
          <stop offset=".58" stopColor="#c5d9ff" />
          <stop offset="1" stopColor="#fff4e6" />
        </linearGradient>
        <linearGradient id="mist">
          <stop stopColor="#e9eeff" />
          <stop offset=".16" stopColor="#e9eeff" stopOpacity=".98" />
          <stop offset=".45" stopColor="#e9eeff" stopOpacity=".5" />
          <stop offset=".79" stopColor="#e9eeff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hill" x2=".2" y2="1">
          <stop stopColor="#728cfa" />
          <stop offset="1" stopColor="#3750bd" />
        </linearGradient>
        <linearGradient id="lake" x2="0" y2="1">
          <stop stopColor="#edf3ff" />
          <stop offset="1" stopColor="#83a8ff" />
        </linearGradient>
        <path
          id="pine"
          d="M0 0v-5h-11l7-12h-5l6-10h-4l5-9h-3l5-14 5 14h-3l5 9h-4l6 10h-5l7 12H1v5Z"
        />
      </defs>
      <path fill="url(#sky)" d="M0 0H600V300H0z" />
      <circle fill="#fff9de" cx="421" cy="100" r="42" />
      <g fill="white" opacity=".74">
        <path d="M150 91q18-6 46-6 15-15 35-10 24-34 55-11 16 2 21 16 65 3 64 7zM450 55q16-5 41-6 17-16 35-12 26-35 61-8l22-1v17zM346 120q47-12 66-10l44-2 32 8z" />
      </g>
      <path
        fill="#a7befc"
        d="M90 179 225 132 248 139 312 100 337 116 349 113 404 151 447 134 519 163 603 80V230H90Z"
      />
      <path
        fill="#7b9aea"
        d="M209 176 299 132 329 146 387 183 444 148 461 149 524 94 538 98 590 57 613 82V235H150Z"
      />
      <path
        fill="#dce6ff"
        d="m590 57-39 56 3-16-39 32 9-35 14 4zM312 100l-40 43 33-23 14 7-2-13 29 11z"
      />
      <path
        fill="#6183df"
        d="M180 185 279 147 360 186 406 190 474 166 527 140 600 108V231H100Z"
      />
      {trees(440, 186, 603, -0.42, 24, "#6183df")}
      <path fill="url(#lake)" d="M180 194H600V300H180z" />
      <path
        fill="#fff"
        opacity=".7"
        d="M285 205h190l-114 3zM416 217h124l-90 3zM328 230h75l-55 2zM365 249h101l-75 3z"
      />
      <path fill="#5679e3" d="M120 142Q268 160 380 217L70 241Z" />
      {trees(194, 156, 352, 0.36, 32, "#5679e3")}
      <path
        fill="url(#hill)"
        d="M600 154Q541 186 503 193T422 228l114 1-73 20-123 51h260z"
      />
      {trees(452, 221, 608, -0.42, 42, "#5a73db")}
      <path fill="#304bb3" d="M600 201 485 262 430 275 382 300H600Z" />
      {trees(464, 279, 610, -0.45, 69, "#304bb3")}
      <path fill="#263e96" d="M600 228 539 266 491 300H600Z" />
      {trees(515, 298, 613, -0.56, 102, "#263e96")}
      <path fill="#5876db" d="M0 235Q160 180 340 262L460 300H0Z" />
      {trees(211, 228, 368, 0.32, 56, "#5876db")}
      <g fill="none" stroke="#425a9d" strokeWidth="1.9" strokeLinecap="round">
        <path d="M352 64q8-1 11 5 2-6 10-8M317 46q6 0 9 4 2-5 7-6M392 34q5 0 7 4 2-4 6-5" />
      </g>
      <path fill="url(#mist)" d="M0 0H600V300H0Z" />
    </svg>
  );
}
