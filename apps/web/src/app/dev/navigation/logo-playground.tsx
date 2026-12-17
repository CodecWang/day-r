import { Download, Pause, Play } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useLocale } from 'next-intl';
import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import styles from './logo-playground.module.css';

const labels = {
  zh: {
    title: '应用图标',
    loading: '加载动画',
    motions: ['镜缘环绕', '星芒呼吸', '反光扫过镜片', '镜片聚光，点亮星芒'],
    play: '播放动画',
    pause: '暂停动画',
    reduced: '已跟随系统减少动态效果',
    symbols: '影像与记忆',
    initials: '字母与圆镜',
    background: '预览底色',
    tagline: '每一天，都在这里。',
    story: 'ℝ 代表所有实数。就像连续的时间，DayR 收藏的不只是特别的日子，还有每一个平凡的瞬间。',
    concepts: [
      ['山间星光', '山脊穿过 ℝ 的留白，AI 星光从画面右上角升起。'],
      ['叠放的日子', '两张照片错落叠放，左边缘形成 ℝ 的双竖线。'],
      ['私藏相册', 'R 的弧线扣住相框，星形锁孔代表只为你工作的 AI。'],
      ['ℝ 圆镜', '导航原版。镜头、搜索和实数符号共用一个轮廓。'],
      ['镜中星', '把 AI 星光收进镜片，像镜头里的一点反光。'],
      ['星轨', '在圆环右上方留出缺口，让星光接续镜缘。'],
      ['取景山窗', '双竖线化作相册书脊，镜片里留下远山和星光。'],
      ['日出', '半轮太阳从地平线升起，代表相册里新的一天。'],
      ['星印', '用实心镜片衬出镂空星光，缩小时轮廓更醒目。'],
      ['双环镜头', '内外两圈勾出镜筒和前镜片，弧形高光落在左上角。'],
      ['六叶光圈', '六片光圈叶沿圆镜旋合，中央留出六边形的进光口。'],
      ['星光镀膜', '深色镜片里映出一颗 AI 星光，亮弧沿镜片边缘展开。'],
      ['ℝ 弧光', '沿用 ℝ 圆镜，只在镜片右上方留一弯反光。'],
      ['星隙', '四张照片围出一颗星。AI 藏在照片之间，帮你发现它们的联系。'],
      ['一叠晴天', '相片一张张叠起，最上面那张还留着阳光和山影。'],
      ['光叶', '四片旋转的光圈叶围出星芒，让快门与 AI 共用一个形状。'],
      ['今日取景', '取景框里，太阳正越过地平线。每一天都值得按下快门。'],
      ['密藏', '把小锁藏进相册的装订边，封面仍是一张风景照。'],
      ['长日', '一笔连起两座山和无限符号，让日子沿着山脊延续。'],
      ['星轨弧光', '镜片内侧的反光与外圈星芒相呼应。'],
    ],
    download: '下载 SVG',
  },
  en: {
    title: 'App icon',
    loading: 'Loading animations',
    motions: ['Ring sweep', 'Pulsing star', 'Moving reflection', 'A glint lights the star'],
    play: 'Play animations',
    pause: 'Pause animations',
    reduced: 'Reduced motion is enabled',
    symbols: 'Images & memories',
    initials: 'Letterforms & lenses',
    background: 'Preview background',
    tagline: 'Every day, right here.',
    story:
      'ℝ is the set of all real numbers. Like a continuous timeline, DayR holds the ordinary moments as well as the milestones.',
    concepts: [
      ['Starlight', 'A mountain ridge crosses the counter of ℝ, with an AI spark rising above it.'],
      ['Days in layers', 'Two overlapping photos trace the twin strokes of ℝ.'],
      [
        'Private album',
        'The curve of R locks the frame. A star-shaped keyhole stands for AI that works just for you.',
      ],
      [
        'ℝ round lens',
        'The original navigation mark combines a lens, search and the real numbers.',
      ],
      ['Lens flare', 'An AI spark glints inside the lens.'],
      ['Orbit', 'A spark completes the open upper edge of the lens.'],
      ['Mountain view', 'An album spine frames a ridge and a star.'],
      ['Daybreak', 'The rising sun marks a new day in the library.'],
      ['Star stamp', 'A star cut out of a solid lens keeps a bold silhouette at small sizes.'],
      [
        'Twin lens rings',
        'Two concentric rings outline the barrel and front glass, with a glint at the top left.',
      ],
      ['Six-blade aperture', 'Six iris blades spiral around a hexagonal opening in the lens.'],
      ['Starlit glass', 'A curved reflection and an AI spark catch the light on a solid lens.'],
      ['ℝ glint', 'A single curved reflection follows the upper right of the original ℝ lens.'],
      [
        'Between frames',
        'Four photos frame a star in the gaps. AI finds the connections between them.',
      ],
      ['Sunny prints', 'A stack of prints with sunlit peaks on the top photograph.'],
      ['Light blades', 'Four shutter blades carve out a star, combining photography and AI.'],
      ['Frame today', 'The sun rises inside a viewfinder. Every day is worth a shot.'],
      ['Under lock', 'A small lock binds the album, keeping the landscape on its cover.'],
      ['Endless days', 'A continuous ridgeline forms an infinity sign beneath the sun.'],
      ['Orbit glint', 'A reflection inside the lens echoes the spark on the rim.'],
    ],
    download: 'Download SVG',
  },
};

function Spark({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${r / 10})`}
      fill="currentColor"
      stroke="none"
      d="M0-10C1.3-3.4 3.4-1.3 10 0 3.4 1.3 1.3 3.4 0 10-1.3 3.4-3.4 1.3-10 0-3.4-1.3-1.3-3.4 0-10Z"
    />
  );
}

function Starlight() {
  return (
    <>
      <g strokeWidth="7.5">
        <path d="M21 79V26Q21 21 26 21H51Q54 21 57 22M35 22V79" />
        <path d="M76 43C75 53 67 60 55 60H35M55 60L75 79" />
      </g>
      <circle cx="47" cy="33" r="3.6" fill="currentColor" stroke="none" />
      <path d="M36 55 46 45 51 50 61 39 69 48" strokeWidth="5" />
      <Spark x={77} y={23} r={13.5} />
    </>
  );
}

function Layers() {
  return (
    <>
      <path d="M24 27Q15 28 15 37V72Q15 81 24 81H46" strokeWidth="6" />
      <g strokeWidth="7">
        <path d="M30 67V26Q30 18 38 18H70Q78 18 78 26V49Q78 57 70 57H31M58 57 80 80" />
        <path d="M32 50 45 37Q47 35 49 37L67 55" strokeWidth="5.5" />
      </g>
      <Spark x={63} y={33} r={9.5} />
    </>
  );
}

function Vault() {
  return (
    <>
      <path d="M32 37V30A18 18 0 0 1 68 30V37" strokeWidth="7" />
      <path
        d="M21 77V44Q21 37 28 37H65A15 15 0 0 1 65 67H36M35 38V78M59 67 74 82"
        strokeWidth="7"
      />
      <Spark x={56} y={52} r={11} />
    </>
  );
}

export function RoundLens() {
  return (
    <g strokeWidth="2">
      <circle cx="11.5" cy="9.5" r="6.5" pathLength="100" />
      <path d="M5 9.5V21M9 3.5V21M16 14l6 7" />
    </g>
  );
}

function Reflection() {
  return (
    <path className={styles.reflection} d="M11.9 5.9a3.65 3.65 0 0 1 3.2 3.2" strokeWidth="1.5" />
  );
}

function LensGlint() {
  return (
    <>
      <RoundLens />
      <Reflection />
    </>
  );
}

function LensFlare() {
  return (
    <>
      <RoundLens />
      <Spark x={13.4} y={9.5} r={2.9} />
    </>
  );
}

function Orbit() {
  return (
    <>
      <path d="M13 3.2A6.5 6.5 0 1 0 18 9.5M5 9.5V21M9 3.5V21M16 14l6 7" strokeWidth="2" />
      <g className={styles.star}>
        <Spark x={18.3} y={4.4} r={3.6} />
      </g>
    </>
  );
}

function OrbitGlint() {
  return (
    <>
      <Orbit />
      <Reflection />
    </>
  );
}

function MountainView() {
  return (
    <>
      <g strokeWidth="2">
        <path d="M3 20V10Q3 5 7 3M7 21V10a6.5 6.5 0 1 1 6.5 6.5H7M17 15.5 22 21" />
        <path d="m7.5 14 4-4 5.5 5.5" strokeWidth="1.6" />
      </g>
      <Spark x={15.5} y={8.3} r={2.9} />
    </>
  );
}

function Daybreak() {
  return (
    <g strokeWidth="2">
      <path d="M3 21V10a8 8 0 0 1 16 0M7 5V21M7 15H13Q17 15 19 10M14 15 20 21" />
      <path d="M7 10H19" strokeWidth="1.6" />
      <path d="M10 10a3 3 0 0 1 6 0Z" fill="currentColor" stroke="none" />
    </g>
  );
}

function StarStamp() {
  return (
    <>
      <path
        fill="currentColor"
        fillRule="evenodd"
        stroke="none"
        d="M3 21V10a9 9 0 0 1 9-9v2a7 7 0 0 0-7 7v11a1 1 0 0 1-2 0ZM7 21V10a7 7 0 1 1 7 7H10v4a1.5 1.5 0 0 1-3 0ZM14 5Q14.7 9.3 19 10Q14.7 10.7 14 15Q13.3 10.7 9 10Q13.3 9.3 14 5Z"
      />
      <path d="M17 15.5 21.5 21" strokeWidth="3" />
    </>
  );
}

function LensBody() {
  return (
    <g strokeWidth="1.9">
      <path d="M2.5 21V9.5Q2.5 5.5 5.8 2.4M5.75 9.5V21M17.8 15 22 21" />
      <circle cx="13" cy="9.5" r="7.25" />
    </g>
  );
}

function TwinRings() {
  return (
    <>
      <LensBody />
      <circle cx="13" cy="9.5" r="4.6" strokeWidth="1.4" />
      <path d="M10.5 9a2.6 2.6 0 0 1 2-2" strokeWidth="1.25" />
    </>
  );
}

function Aperture() {
  return (
    <>
      <LensBody />
      <g transform="translate(13 9.5)" strokeWidth="1.25">
        {[0, 60, 120, 180, 240, 300].map((angle) => (
          <path key={angle} transform={`rotate(${angle})`} d="M-6.8-2.425H1.4" />
        ))}
      </g>
    </>
  );
}

function StarlitGlass() {
  return (
    <>
      <LensBody />
      <path
        fill="currentColor"
        fillRule="evenodd"
        stroke="none"
        d="M13 4.4a5.1 5.1 0 1 0 0 10.2 5.1 5.1 0 1 0 0-10.2Z
           M14.2 5.7Q14.6 8.2 17.1 8.6Q14.6 9 14.2 11.5Q13.8 9 11.3 8.6Q13.8 8.2 14.2 5.7Z
           M9.25 9.5Q10 12.4 13.1 13.1Q9 13.5 9.25 9.5Z"
      />
    </>
  );
}

function BetweenFrames() {
  return (
    <g fill="currentColor" stroke="none">
      {[0, 90, 180, 270].map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle} 12 12)`}
          d="M2 5.5Q2 2 5.5 2H10Q11.4 2 11.2 3.5C10.5 8.6 8.6 10.5 3.5 11.2Q2 11.4 2 10Z"
        />
      ))}
    </g>
  );
}

function SunnyPrints() {
  return (
    <g strokeWidth="1.9">
      <path d="M4 7 1.9 17.8Q1.5 20 3.8 20.4L14 22" />
      <rect x="6.5" y="2.5" width="15" height="16" rx="3" />
      <path d="m7 14 4.5-4.5 4 4 2.5-2.5 3.5 3.5" />
      <circle cx="16.7" cy="7" r="1.65" fill="currentColor" stroke="none" />
    </g>
  );
}

function LightBlades() {
  return (
    <g fill="currentColor" stroke="none">
      {[0, 90, 180, 270].map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle} 12 12)`}
          d="M2.1 10.6A10 10 0 0 1 12 2L10.7 7C10 9.7 8.7 10.6 6 10.6Z"
        />
      ))}
    </g>
  );
}

function FrameToday() {
  return (
    <g strokeWidth="2">
      <path d="M2 8V5Q2 3 4 3H8M16 3H20Q22 3 22 5V8M22 16V19Q22 21 20 21H16M8 21H4Q2 21 2 19V16" />
      <path d="M4.5 13H19.5M9 16.5H15" />
      <path d="M6.5 13a5.5 5.5 0 0 1 11 0Z" fill="currentColor" stroke="none" />
    </g>
  );
}

function UnderLock() {
  return (
    <g strokeWidth="1.9">
      <path d="M3 8V6Q3 3 6 3H18Q21 3 21 6V18Q21 21 18 21H6Q3 21 3 18M8 3V7M8 18V21" />
      <path d="m11 17 5.5-6 4.5 5" />
      <circle cx="13" cy="8" r="1.6" fill="currentColor" stroke="none" />
      <path d="M2.7 12V10a2.6 2.6 0 0 1 5.2 0V12" strokeWidth="1.6" />
      <rect x="1" y="11" width="8.6" height="6.5" rx="1.7" fill="currentColor" stroke="none" />
    </g>
  );
}

function EndlessDays() {
  return (
    <>
      <path
        d="M12 14 8.2 9.8Q6 7.4 4.4 10.4L2.2 15Q.7 19 5 19H6Q8 19 9.8 16.8L15.8 9.8Q18 7.4 19.6 10.4L21.8 15Q23.3 19 19 19H18Q16 19 14.2 16.8Z"
        strokeWidth="2.1"
      />
      <circle cx="12" cy="5.7" r="2.4" fill="currentColor" stroke="none" />
    </>
  );
}

const initials = [
  Starlight,
  Layers,
  Vault,
  RoundLens,
  LensFlare,
  Orbit,
  MountainView,
  Daybreak,
  StarStamp,
  TwinRings,
  Aperture,
  StarlitGlass,
  LensGlint,
];
const symbols = [BetweenFrames, SunnyPrints, LightBlades, FrameToday, UnderLock, EndlessDays];
const concepts = [...initials, ...symbols, OrbitGlint];
const loaders = [
  { mark: RoundLens, motion: styles.ring },
  { mark: Orbit, motion: styles.orbit },
  { mark: LensGlint, motion: styles.glint },
  { mark: OrbitGlint, motion: styles.fusion },
];

function AppLogo({
  concept,
  size,
  ref,
}: {
  concept: number;
  size: number;
  ref?: React.Ref<SVGSVGElement>;
}) {
  const Mark = concepts[concept];
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      style={{ width: size, height: size }}
      viewBox={concept < 3 ? '8 7 84 84' : '0 0 24 24'}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <Mark />
    </svg>
  );
}

export function LogoPlayground() {
  const copy = labels[useLocale()];
  const [concept, setConcept] = useState(concepts.indexOf(OrbitGlint));
  const [background, setBackground] = useState(false);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const selected = loaders.find(({ mark }) => mark === concepts[concept]);
  const logoRef = useRef<SVGSVGElement>(null);
  const download = () => {
    const logo = logoRef.current?.cloneNode(true);
    if (!(logo instanceof SVGSVGElement)) return;
    logo.removeAttribute('style');
    logo.querySelectorAll('[class]').forEach((element) => element.removeAttribute('class'));
    logo.setAttribute('width', '1024');
    logo.setAttribute('height', '1024');
    const svg = new XMLSerializer().serializeToString(logo);
    const link = document.createElement('a');
    link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    link.download = `dayr-${concept + 1}.svg`;
    link.click();
  };

  return (
    <section
      id="logo"
      aria-labelledby="logo-heading"
      className={cn('flex flex-col gap-4', paused && styles.paused)}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="logo-heading" className="text-lg font-medium">
          {copy.title}
        </h2>
        <Button
          variant={background ? 'secondary' : 'outline'}
          size="sm"
          className="rounded-full"
          aria-pressed={background}
          onClick={() => setBackground(!background)}
        >
          {copy.background}
        </Button>
      </div>
      <div className="grid items-center justify-items-center gap-7 py-6 sm:grid-cols-2">
        <div
          className={cn(
            'rounded-[23%] p-5',
            selected?.motion,
            background && 'bg-foreground text-background',
          )}
        >
          <AppLogo ref={logoRef} concept={concept} size={192} />
        </div>
        <div className="flex min-w-0 flex-col items-center gap-6">
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-3">
              <AppLogo concept={concept} size={42} />
              <span className="text-4xl font-semibold tracking-tight">DayR</span>
            </div>
            <p className="text-sm text-muted-foreground">{copy.tagline}</p>
          </div>
          <div className="flex items-end gap-5">
            {[64, 40, 24, 16].map((size) => (
              <div key={size} className="flex flex-col items-center gap-2 text-xs tabular-nums">
                <AppLogo concept={concept} size={size} />
                <span className="text-muted-foreground">{size}px</span>
              </div>
            ))}
          </div>
          <p className="text-sm" aria-live="polite">
            {copy.concepts[concept][0]}
          </p>
          <Button variant="outline" size="sm" className="rounded-full" onClick={download}>
            <Download data-icon="inline-start" />
            {copy.download}
          </Button>
        </div>
      </div>
      <div id="logo-loading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{copy.loading}</h3>
          {reduced ? (
            <span className="text-xs text-muted-foreground">{copy.reduced}</span>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full"
              onClick={() => setPaused(!paused)}
            >
              {paused ? <Play data-icon="inline-start" /> : <Pause data-icon="inline-start" />}
              {paused ? copy.play : copy.pause}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {loaders.map(({ mark, motion }, position) => {
            const index = concepts.indexOf(mark);
            return (
              <Button
                key={motion}
                variant={concept === index ? 'secondary' : 'outline'}
                aria-pressed={concept === index}
                className="h-auto flex-col gap-2 rounded-2xl px-2 py-5 whitespace-normal"
                onClick={() => setConcept(index)}
              >
                <span className={motion}>
                  <AppLogo concept={index} size={56} />
                </span>
                <span>{copy.concepts[index][0]}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {copy.motions[position]}
                </span>
              </Button>
            );
          })}
        </div>
      </div>
      {[
        { title: copy.symbols, marks: symbols },
        {
          title: copy.initials,
          marks: initials.filter((mark) => !loaders.some((loader) => loader.mark === mark)),
        },
      ].map(({ title, marks }) => (
        <div key={title} className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">{title}</h3>
          <div className="grid gap-3 md:grid-cols-3">
            {marks.map((mark) => {
              const index = concepts.indexOf(mark);
              const [name, description] = copy.concepts[index];
              return (
                <Button
                  key={name}
                  variant={concept === index ? 'secondary' : 'outline'}
                  aria-pressed={concept === index}
                  className="h-auto justify-start gap-3 rounded-2xl p-4 text-left whitespace-normal"
                  onClick={() => setConcept(index)}
                >
                  <span className="shrink-0">
                    <AppLogo concept={index} size={60} />
                  </span>
                  <span className="flex flex-col gap-1">
                    <span>{name}</span>
                    <span className="text-xs font-normal text-muted-foreground">{description}</span>
                  </span>
                </Button>
              );
            })}
          </div>
        </div>
      ))}
      <p className="text-sm text-muted-foreground">{copy.story}</p>
    </section>
  );
}
