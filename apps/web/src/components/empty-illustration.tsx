import styles from './empty-illustration.module.css';

export type Illustration =
  | 'photos'
  | 'albums'
  | 'search'
  | 'cat'
  | 'ai'
  | 'offline'
  | 'broken-link'
  | 'not-found';

// Transform whole SVG layers so moving a part doesn't relayout its paths every frame.
function Layer({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 200 150"
      fill="none"
      stroke="var(--ink)"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function Print() {
  return (
    <>
      <rect x="55" y="29" width="90" height="89" rx="8" fill="var(--card)" />
      <rect x="63" y="37" width="74" height="63" rx="4" fill="var(--sky)" stroke="none" />
      <circle className={styles.sun} cx="114" cy="55" r="8" fill="var(--sun)" stroke="none" />
      <path
        d="M63 87 84 62Q87 59 90 62L122 100H67Q63 100 63 96Z"
        fill="var(--ridge)"
        stroke="none"
      />
      <path d="m82 100 30-27q3-3 6 0l19 17v6q0 4-4 4Z" fill="var(--ink)" stroke="none" />
      <path d="M87 109h26" opacity=".3" />
    </>
  );
}

function Albums() {
  return (
    <>
      <Layer>
        <rect x="39" y="40" width="122" height="81" rx="10" fill="var(--ridge)" />
      </Layer>
      <Layer className={styles.peek}>
        <g transform="translate(9 -7) rotate(10 100 90) scale(.91)">
          <Print />
        </g>
      </Layer>
      <Layer className={styles.cover}>
        <rect x="39" y="61" width="122" height="61" rx="9" fill="var(--sky)" />
        <path d="M57 62v59" />
        <path d="M34 77h11m-11 14h11m-11 14h11" strokeWidth="5" />
        <rect x="88" y="80" width="42" height="22" rx="4" fill="var(--card)" />
        <path d="M98 91h22" />
      </Layer>
    </>
  );
}

function PhotoBot() {
  return (
    <>
      <Layer>
        <rect x="65" y="85" width="70" height="40" rx="18" fill="var(--ridge)" />
      </Layer>
      <div className={styles.peek}>
        <Layer>
          <path d="M100 44V28" />
          <circle cx="100" cy="24" r="6" fill="var(--sun)" />
          <rect x="41" y="57" width="118" height="23" rx="9" fill="var(--ridge)" />
          <rect x="51" y="38" width="98" height="59" rx="22" fill="var(--sky)" />
          <rect x="62" y="49" width="76" height="37" rx="16" fill="var(--ink)" />
          <path d="M95 73q5 6 10 0" stroke="var(--sky)" />
        </Layer>
        <Layer className={styles.eyes}>
          <path d="M82 64v8m36-8v8" stroke="var(--sky)" strokeWidth="6" />
        </Layer>
      </div>
      <Layer>
        <g transform="translate(51 73) scale(.49) rotate(-8 100 75)" strokeWidth="5">
          <Print />
        </g>
        <rect x="61" y="102" width="20" height="16" rx="8" fill="var(--sky)" />
        <rect x="119" y="102" width="20" height="16" rx="8" fill="var(--sky)" />
      </Layer>
      <Layer className={styles.glint}>
        <path d="M139 6q2 13 13 14-11 2-13 14-2-12-13-14 11-1 13-14Z" fill="var(--sun)" />
        <path d="M44 32v10m-5-5h10" stroke="var(--sun)" />
      </Layer>
    </>
  );
}

function Cat() {
  return (
    <>
      <Layer className={styles.tail}>
        <path d="M123 116Q176 120 160 70" strokeWidth="16" />
        <path d="M123 116Q176 120 160 70" stroke="var(--ridge)" strokeWidth="11" />
      </Layer>
      <Layer>
        <path
          d="M61 117Q66 66 99 68Q135 68 142 115Q142 127 131 127H67Q57 127 61 117Z"
          fill="var(--ridge)"
        />
        <circle cx="60" cy="113" r="16" fill="var(--sun)" />
        <path d="m49 104q15 3 19 21m-22-11q13 1 15 14" />
        <ellipse cx="83" cy="118" rx="14" ry="9" fill="var(--sky)" />
        <ellipse cx="119" cy="118" rx="14" ry="9" fill="var(--sky)" />
      </Layer>
      <CatFace />
    </>
  );
}

function CatFace() {
  return (
    <div className={styles.peek}>
      <Layer>
        <path
          d="M56 62 58 30Q59 24 64 28L84 43Q98 40 108 43L129 28Q134 24 135 31L137 62C151 114 39 114 56 62Z"
          fill="var(--sky)"
        />
        <path d="m66 50 1-12 10 9m40 0 10-9 1 12" fill="var(--sun)" stroke="none" />
        <path d="m93 73 3 2 3-2m-10 5q3 5 7-2 3 7 7 2M44 71l19 3m-17 8 17-3m67-5 19-3m-19 8 17 3" />
      </Layer>
      <Layer className={styles.eyes}>
        <ellipse cx="77" cy="68" rx="2" ry="4" fill="var(--ink)" />
        <ellipse cx="115" cy="68" rx="2" ry="4" fill="var(--ink)" />
      </Layer>
    </div>
  );
}

function LostPage() {
  const four = 'M30 54h15v35h8v12h-8v13H32v-13H9V90Zm2 18L22 89h10Z';
  return (
    <>
      <Layer>
        <path d={four} fillRule="evenodd" fill="var(--ridge)" transform="rotate(-7 31 84)" />
        <path
          d={four}
          fillRule="evenodd"
          fill="var(--ridge)"
          transform="translate(138 0) rotate(7 31 84)"
        />
        <rect x="68" y="42" width="14" height="9" rx="3" fill="var(--sun)" />
        <path d="M80 52l7-11h26l7 11" fill="var(--ridge)" />
        <rect x="60" y="50" width="80" height="68" rx="12" fill="var(--sky)" />
        <circle cx="130" cy="60" r="3" fill="var(--sun)" stroke="none" />
        <circle cx="100" cy="84" r="31" fill="var(--card)" />
        <circle cx="100" cy="84" r="26" fill="var(--ridge)" />
      </Layer>
      <div className={styles.lens}>
        <CatFace />
      </div>
      <Layer>
        <ellipse cx="89" cy="108" rx="6" ry="4" fill="var(--sky)" />
        <ellipse cx="111" cy="108" rx="6" ry="4" fill="var(--sky)" />
      </Layer>
      <Layer className={styles.flash}>
        <path d="M113 30v-9m10 13 7-9m0 17 10-4" stroke="var(--sun)" strokeWidth="4" />
      </Layer>
    </>
  );
}

export function EmptyIllustration({ name }: { name: Illustration }) {
  return (
    <div className={styles.art} data-illustration={name} aria-hidden="true">
      <Layer>
        <ellipse cx="100" cy="132" rx="61" ry="5" fill="var(--ink)" opacity=".12" stroke="none" />
      </Layer>
      {name === 'photos' && (
        <>
          <Layer className={styles.fan}>
            <rect
              transform="rotate(-14 100 92)"
              x="41"
              y="30"
              width="90"
              height="88"
              rx="8"
              fill="var(--ridge)"
            />
          </Layer>
          <Layer className={styles.peek}>
            <g transform="rotate(8 100 85) translate(8 -3)">
              <Print />
            </g>
          </Layer>
        </>
      )}
      {name === 'albums' && <Albums />}
      {name === 'cat' && <Cat />}
      {name === 'ai' && <PhotoBot />}
      {name === 'not-found' && <LostPage />}
      {name === 'offline' && (
        <Layer className={styles.peek}>
          <path d="M63 108a24 24 0 0 1-3-48 38 38 0 0 1 74 6 21 21 0 0 1 2 42Z" fill="var(--sky)" />
          <path d="M77 71q23-19 46 0M86 82q14-12 28 0" strokeWidth="5" />
          <circle cx="100" cy="92" r="3" fill="var(--ink)" />
          <path d="m73 49 54 56" stroke="var(--card)" strokeWidth="10" />
          <path d="m73 49 54 56" strokeWidth="4" />
        </Layer>
      )}
      {name === 'broken-link' && (
        <>
          <Layer className={styles.peek}>
            <path
              d="m110 49 10-10a25 25 0 0 1 36 36l-17 17a25 25 0 0 1-35 0l10-10a11 11 0 0 0 15 0l17-17a11 11 0 0 0-16-16l-10 10Z"
              fill="var(--ridge)"
            />
          </Layer>
          <Layer>
            <path
              d="m90 103-10 10a25 25 0 0 1-36-36l17-17a25 25 0 0 1 35 0L86 70a11 11 0 0 0-15 0L54 87a11 11 0 0 0 16 16l10-10Z"
              fill="var(--sky)"
            />
            <path d="m89 41-5-12m-7 17-11-6m45 68 4 13m7-18 12 6" strokeWidth="4" />
          </Layer>
        </>
      )}
      {name === 'search' && (
        <>
          <Layer>
            <g transform="translate(-18 0) rotate(-8 100 75)" opacity=".55">
              <Print />
            </g>
          </Layer>
          <Layer className={styles.scan}>
            <path d="m138 94 24 25" strokeWidth="13" />
            <path d="m138 94 24 25" stroke="var(--ridge)" strokeWidth="7" />
            <circle cx="118" cy="73" r="32" strokeWidth="5" fill="var(--card)" fillOpacity=".94" />
            <path d="M96 68q2-11 13-15" stroke="var(--ridge)" strokeWidth="4" />
            <path
              className={styles.question}
              d="M111 68a8 8 0 1 1 12 6q-5 3-5 7m0 7v.5"
              strokeWidth="4"
            />
          </Layer>
        </>
      )}
      <Layer className={styles.glint}>
        <g fill="var(--sun)" stroke="none">
          <path d="M166 20q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11" />
          <circle cx="25" cy="91" r="3" />
          <circle cx="179" cy="59" r="2" />
        </g>
      </Layer>
    </div>
  );
}
