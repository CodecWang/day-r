'use client';

import { ChevronDown, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useState } from 'react';

import { SelectField } from '@/components/form-controls';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

import { LogoPlayground, RoundLens } from './logo-playground';

const labels = {
  zh: {
    title: 'DayR 品牌与导航',
    shadows: '阴影对比',
    none: '深浅色均无阴影',
    both: '深浅色均有阴影',
    darkOnly: '仅深色有阴影',
    previewHint: '切换主题对比三种方案。主题设置与 DayR 共用，阴影仅供预览。',
    hint: '用 B 下方的下拉框搭配文字和图标。点任一导航项，A 和 B 会同步选中，不会跳转。',
    current: '初版',
    custom: '自由组合',
    center: '中间图标',
    search: '放大镜',
    lens: '放大镜内嵌 R',
    fused: 'R 字形放大镜',
    strong: 'R 长直笔',
    roundReal: 'ℝ 圆镜',
    boldReal: 'ℝ 双竖镜',
    serifReal: 'ℝ 衬线镜',
    smartReal: '智能 ℝ',
    smartSearch: '智能放大镜',
    chat: 'R 对话气泡',
    smartR: '智能 R',
    gallery: '搜索与 AI 入口',
    sizes: '左侧为放大细节，右侧为导航原寸（16 px）。点击应用到 B。',
    states: ['导航', '展开搜索', 'AI 对话'],
    photos: ['日常', 'R', 'ℝ', '瞬间', '时光', '拾光', '影响', '时刻', '光阴', '日记'],
    albums: ['珍藏', '片集', '合集', '收藏', '集合'],
    explore: ['偶遇', '漫游', '发现', '回忆', '寻迹'],
    settings: '我的',
    find: '找找',
  },
  en: {
    title: 'DayR brand & navigation',
    shadows: 'Shadow comparison',
    none: 'No shadow',
    both: 'Shadow in both themes',
    darkOnly: 'Dark theme only',
    previewHint:
      'Switch themes to compare. DayR shares this theme preference, but shadows are previews only.',
    hint: 'Customize B below. Select an item to compare active states without navigating.',
    current: 'Original',
    custom: 'Custom',
    center: 'Center icon',
    search: 'Magnifier',
    lens: 'R in magnifier',
    fused: 'R magnifier',
    strong: 'Tall R',
    roundReal: 'ℝ round lens',
    boldReal: 'ℝ twin stems',
    serifReal: 'ℝ serif lens',
    smartReal: 'Smart ℝ',
    smartSearch: 'Smart search',
    chat: 'R chat bubble',
    smartR: 'Smart R',
    gallery: 'Search and AI icons',
    sizes: 'Enlarged on the left, actual size (16 px) on the right. Select to apply to B.',
    states: ['Navigation', 'Search', 'AI chat'],
    photos: [
      'Days',
      'R',
      'ℝ',
      'Instants',
      'Time',
      'Glimpses',
      'Impact',
      'Moments',
      'Years',
      'Diary',
    ],
    albums: ['Keeps', 'Rolls', 'Series', 'Saved', 'Sets'],
    explore: ['Revisit', 'Roam', 'Discover', 'Memories', 'Traces'],
    settings: 'Me',
    find: 'Find',
  },
};

function Mark(props: React.ComponentProps<'svg'>) {
  return (
    <svg
      {...props}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    />
  );
}

function RealMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M5 21V3h8a5 5 0 0 1 0 10H8.5M8.5 3v18M13 13l6 8" />
    </Mark>
  );
}

function SearchMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <circle cx="10" cy="10" r="8" />
      <path d="m16 16 6 6M8 14V6h2.5a2 2 0 0 1 0 4H8m2 0 3 4" />
    </Mark>
  );
}

function FusedMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M4 21V9.5a7 7 0 1 1 7 7H4M16 14.5l6 6" />
    </Mark>
  );
}

function StrongRMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M4 21V3h7.5a6 6 0 1 1 0 12H4m10-0.5 7 7" />
    </Mark>
  );
}

function RoundRealMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <RoundLens />
    </Mark>
  );
}

function TwinStemMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M3 21V3h9a6 6 0 1 1 0 12H7M7 3v18M14 15l7 6" />
    </Mark>
  );
}

function SerifRealMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M2 3h10a5.5 5.5 0 0 1 0 11H8M4 3v18M8 3v18M2 21h8M13 14l6 7h3" />
    </Mark>
  );
}

function Sparkle() {
  return (
    <path
      fill="currentColor"
      stroke="none"
      d="M18.5 0Q19.2 4.8 24 5.5Q19.2 6.2 18.5 11Q17.8 6.2 13 5.5Q17.8 4.8 18.5 0Z"
    />
  );
}

function SmartSearchMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M12 3.3A7.5 7.5 0 1 0 17.4 12M15.5 16l6 6" />
      <Sparkle />
    </Mark>
  );
}

function ChatMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M8 3h8a6 6 0 0 1 6 6v4a6 6 0 0 1-6 6H9l-6 3 1-4.5A6 6 0 0 1 2 13V9a6 6 0 0 1 6-6Z" />
      <path d="M9.5 15V7h3a2 2 0 0 1 0 4h-3m3 0 3 4" />
    </Mark>
  );
}

function SmartRMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M4 21V4h6M4 13h6a5 5 0 0 0 5-4m-5 4 7 8" />
      <Sparkle />
    </Mark>
  );
}

function SmartRealMark(props: React.ComponentProps<'svg'>) {
  return (
    <Mark {...props}>
      <path d="M3 21V3h8M7 3v18M7 14h4a5.5 5.5 0 0 0 5.3-4M12 14l7 7" />
      <Sparkle />
    </Mark>
  );
}

const items = ['photos', 'albums', 'search', 'explore', 'settings'] as const;
type Item = (typeof items)[number];

export default function NavigationPlayground() {
  const t = useTranslations();
  const locale = useLocale();
  const copy = labels[locale];
  const { theme, setTheme } = useTheme();
  const [active, setActive] = useState<Item>('photos');
  const current = {
    photos: t('photos'),
    albums: t('albums'),
    explore: t('explore'),
    settings: t('settings'),
  };
  const candidates = [
    { label: copy.lens, Icon: SearchMark },
    { label: copy.fused, Icon: FusedMark },
    { label: copy.strong, Icon: StrongRMark },
    { label: copy.roundReal, Icon: RoundRealMark, aiIcon: SmartRealMark },
    { label: copy.boldReal, Icon: TwinStemMark, aiIcon: SmartRealMark },
    { label: copy.serifReal, Icon: SerifRealMark, aiIcon: SmartRealMark },
    { label: copy.smartSearch, Icon: SmartSearchMark },
    { label: copy.chat, Icon: ChatMark },
    { label: copy.smartR, Icon: SmartRMark },
    { label: copy.smartReal, Icon: SmartRealMark, aiIcon: SmartRealMark },
  ];
  const centers: {
    label: string;
    Icon: React.ComponentType<React.ComponentProps<'svg'>>;
    aiIcon?: typeof SmartRealMark;
    caption?: string;
  }[] = [
    { label: copy.search, Icon: Search },
    ...candidates,
    { label: 'ℝ', Icon: RealMark, aiIcon: SmartRealMark },
    { label: `ℝ ${copy.find}`, Icon: RealMark, aiIcon: SmartRealMark, caption: copy.find },
  ];
  const options = {
    photos: [current.photos, ...copy.photos],
    albums: [current.albums, ...copy.albums],
    search: centers.map(({ label }) => label),
    explore: [current.explore, ...copy.explore],
    settings: [current.settings, copy.settings],
  };
  const [choices, setChoices] = useState({
    photos: 0,
    albums: 0,
    search: centers.findIndex(({ Icon }) => Icon === RoundRealMark),
    explore: 0,
    settings: 0,
  });
  const custom = {
    photos: options.photos[choices.photos],
    albums: options.albums[choices.albums],
    explore: options.explore[choices.explore],
    settings: options.settings[choices.settings],
  };
  const variants = [
    { id: 'A', title: copy.current, names: current, ...centers[0] },
    {
      id: 'B',
      title: copy.custom,
      names: custom,
      ...centers[choices.search],
    },
  ];
  const { Icon: PreviewIcon, aiIcon: AiIcon = SmartRMark } = centers[choices.search];
  const control = (item: Item) => ({
    'aria-pressed': active === item,
    onClick: () => setActive(item),
    variant: active === item ? ('secondary' as const) : ('ghost' as const),
  });

  function preview(
    { title, names, Icon, caption }: (typeof variants)[number],
    shadow: 'none' | 'both' | 'darkOnly' = 'none',
  ) {
    const item = (key: Exclude<Item, 'search'>) => (
      <Button
        {...control(key)}
        className={cn(
          'rounded-full px-2 sm:px-4',
          active !== key && 'font-normal',
          locale === 'en' && 'max-sm:px-0 max-sm:text-xs',
        )}
      >
        {names[key]}
        {(names[key] === 'R' || names[key] === 'ℝ') && (
          <span className="sr-only"> {t('photos')}</span>
        )}
      </Button>
    );
    return (
      <fieldset
        aria-label={title}
        className={cn(
          'glass grid w-max max-w-full min-w-0 grid-cols-[1fr_auto_1fr] items-center gap-1 bar-controls p-[3px]',
          shadow === 'both' && 'shadow-(--bar-shadow)',
          shadow === 'darkOnly' && 'dark:shadow-(--bar-shadow)',
          locale === 'en' && 'max-sm:grid-cols-[auto_auto_auto]',
        )}
      >
        <div className="grid grid-cols-2 gap-1">
          {item('photos')}
          {item('albums')}
        </div>
        {caption ? (
          <Button {...control('search')} className="gap-1 rounded-full has-[>svg]:px-2">
            <Icon data-icon="inline-start" />
            {caption}
          </Button>
        ) : (
          <IconButton {...control('search')} label={t('photoSearch.title')}>
            <Icon />
          </IconButton>
        )}
        <div className="grid grid-cols-2 gap-1">
          {item('explore')}
          {item('settings')}
        </div>
      </fieldset>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8 px-3 py-10 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{copy.title}</h1>
        <ToggleGroup
          type="single"
          variant="outline"
          value={theme ?? 'system'}
          onValueChange={(value) => {
            if (value) setTheme(value);
          }}
          aria-label={t('theme')}
        >
          {(['system', 'light', 'dark'] as const).map((value) => (
            <ToggleGroupItem key={value} value={value}>
              {t(value)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </header>
      <LogoPlayground />
      <section aria-labelledby="shadow-comparison" className="flex flex-col gap-2">
        <h2 id="shadow-comparison" className="text-lg font-medium">
          {copy.shadows}
        </h2>
        <p className="text-sm text-muted-foreground">{copy.previewHint}</p>
        <div className="divide-y">
          {(['none', 'both', 'darkOnly'] as const).map((shadow, index) => (
            <div
              key={shadow}
              className="grid items-center justify-items-center gap-3 py-5 md:grid-cols-[1fr_auto_1fr]"
            >
              <h3 className="justify-self-start text-sm font-medium">
                <span className="mr-2 text-muted-foreground">{index + 1}</span>
                {copy[shadow]}
              </h3>
              {preview({ ...variants[0], title: copy[shadow] }, shadow)}
            </div>
          ))}
        </div>
      </section>
      <p className="text-sm text-muted-foreground">{copy.hint}</p>
      <div className="grid items-start gap-x-6 gap-y-6 lg:grid-cols-2">
        {variants.map((variant) => {
          const { id, title } = variant;
          return (
            <section
              key={id}
              className={cn('flex min-w-0 flex-col gap-3', id === 'B' && 'lg:row-span-2')}
            >
              <h2 className="text-sm font-medium">
                <span className="mr-2 text-muted-foreground">{id}</span>
                {title}
              </h2>
              <div className="flex min-h-28 items-center justify-center rounded-2xl bg-muted/50 px-1">
                {preview(variant)}
              </div>
              {id === 'B' && (
                <div className="flex flex-col gap-3 pt-2">
                  {items.map((key) => (
                    <SelectField
                      key={key}
                      label={key === 'search' ? copy.center : current[key]}
                      className="w-44"
                      value={String(choices[key])}
                      options={options[key].map((label, index) => ({
                        label,
                        value: String(index),
                      }))}
                      onValueChange={(value) =>
                        setChoices((prev) => ({ ...prev, [key]: Number(value) }))
                      }
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
        <Collapsible defaultOpen>
          <h2>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="group w-full justify-between rounded-full">
                {copy.gallery}
                <ChevronDown
                  data-icon="inline-end"
                  className="transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none"
                />
              </Button>
            </CollapsibleTrigger>
          </h2>
          <CollapsibleContent>
            <div className="flex flex-col gap-3 p-1">
              <p className="text-sm text-muted-foreground">{copy.sizes}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {candidates.map(({ label, Icon }, index) => (
                  <Button
                    key={label}
                    variant={choices.search === index + 1 ? 'secondary' : 'outline'}
                    aria-pressed={choices.search === index + 1}
                    className="h-auto flex-col rounded-2xl py-3"
                    onClick={() => setChoices((prev) => ({ ...prev, search: index + 1 }))}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="size-12" />
                      <Icon />
                    </span>
                    {label}
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2">
                {[PreviewIcon, Search, AiIcon].map((Icon, index) => (
                  <div
                    key={copy.states[index]}
                    className="flex flex-col items-center gap-2 text-xs"
                  >
                    <Icon className="size-5" aria-hidden />
                    {copy.states[index]}
                  </div>
                ))}
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </div>
  );
}
