'use client';

import { ArrowUpRight, ChevronDown, ScanLine } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useState } from 'react';

import { WaterLevel } from '@/components/tasks/task-card';
import { TaskStatus } from '@/components/tasks/tasks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CardDisclosure } from '@/components/ui/card-disclosure';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { morphTransition, TaskAnchorContext } from '@/components/ui/morph-origin';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';

import preview from './scan-preview.module.css';
import styles from '@/components/tasks/task-card.module.css';

const labels = {
  zh: {
    title: '扫描卡片预览 · 模拟数据',
    digits: 'A · 渐变数字',
    level: 'B · 水位',
    editorial: 'C · 杂志',
    overlay: 'D · 浮层',
    combined: 'E · 大字水位',
    combinedOverlay: 'F · 大字水位浮层',
    compact: 'G · 精简水位',
    partial: 'H · 警告',
    failed: 'I · 失败',
    showIssue: '查看问题',
    hideIssue: '收起问题',
    partialIssue: '有 12 个文件无法读取，其余 988 个文件已处理。',
    failedIssue: '扫描目录已断开连接，剩余 580 个文件未处理。',
    play: '播放',
    pause: '暂停',
    replay: '重播',
  },
  en: {
    title: 'Scan preview · Simulated data',
    digits: 'A · Gradient',
    level: 'B · Water level',
    editorial: 'C · Editorial',
    overlay: 'D · Overlay',
    combined: 'E · Digits + level',
    combinedOverlay: 'F · Digits + level + overlay',
    compact: 'G · Compact',
    partial: 'H · Warning',
    failed: 'I · Failure',
    showIssue: 'View issue',
    hideIssue: 'Hide issue',
    partialIssue: '12 files could not be read. The other 988 files were processed.',
    failedIssue: 'The source directory disconnected. 580 files remain unprocessed.',
    play: 'Play',
    pause: 'Pause',
    replay: 'Replay',
  },
};

type OverlayVariant = 'overlay' | 'combinedOverlay';
type Variant =
  | 'digits'
  | 'level'
  | 'editorial'
  | 'combined'
  | 'compact'
  | OverlayVariant
  | 'partial'
  | 'failed';

const records = [
  { time: '14:28', status: 'completed', percent: 100 },
  { time: '14:21', status: 'partial', percent: 100 },
  { time: '14:17', status: 'failed', percent: 42 },
] as const;

function ScanHistory({ compact = false }: { compact?: boolean }) {
  const t = useTranslations();
  return (
    <>
      <h4 className="text-sm font-medium">{t('taskHistory')}</h4>
      <ul className="divide-y text-sm tabular-nums">
        {records.map(({ time, status, percent }, index) => (
          <li key={time} className="flex flex-wrap items-center gap-3 py-3">
            <span className="font-mono">#082{3 - index}</span>
            <span className="mr-auto text-muted-foreground">{time}</span>
            {percent < 100 && <span>{percent}%</span>}
            <TaskStatus status={status} iconOnly={compact} />
          </li>
        ))}
      </ul>
    </>
  );
}

function ScanCard({ variant, value }: { variant: Variant; value: number }) {
  const t = useTranslations();
  const copy = labels[useLocale()];
  const issueCard = variant === 'partial' || variant === 'failed';
  const done = value === (variant === 'failed' ? 42 : 100);
  const issue = issueCard && done ? variant : null;
  const overlay = variant === 'overlay' || variant === 'combinedOverlay';
  const compact = variant === 'compact' || issueCard;
  const [showIssue, setShowIssue] = useState(false);
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = (
    <button
      type="button"
      {...(!overlay && {
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
        onClick: () => setOpen(!open),
      })}
      className="group flex flex-wrap items-center gap-2 text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
    >
      <ScanLine aria-hidden className="size-5" />
      {t('scan')}
      <span className="text-xs font-normal text-muted-foreground">{copy[variant]}</span>
      {overlay ? (
        <ArrowUpRight aria-hidden className="ml-auto size-4" />
      ) : (
        <ChevronDown
          aria-hidden
          className="ml-auto size-4 transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none"
        />
      )}
    </button>
  );
  return (
    <Card
      className={cn(
        'gap-0 overflow-clip rounded-[32px] py-0',
        variant === 'level' && 'rounded-xl',
        variant === 'editorial' && preview.editorial,
        overlay && 'border-transparent bg-transparent shadow-none',
      )}
    >
      <CardHeader className="relative isolate overflow-clip p-5" data-done={done}>
        {(compact ||
          variant === 'level' ||
          variant === 'combined' ||
          variant === 'combinedOverlay') && <WaterLevel value={value} />}
        <CardTitle className="grid">
          {overlay ? <DialogTrigger asChild>{trigger}</DialogTrigger> : trigger}
        </CardTitle>
        {compact && <CardDescription className="text-xs">{t('scanTaskHint')}</CardDescription>}
        <div
          className={cn(
            'mt-5 flex flex-col items-start justify-end gap-1 text-sm tabular-nums',
            !compact && 'min-h-16',
            issueCard && 'min-h-27',
          )}
        >
          {compact && done && !issue ? (
            <>
              <span className="sr-only">{t('completed')}</span>
              <span>{t('taskFilesProcessed', { count: 1000 })}</span>
            </>
          ) : (
            <>
              {issue ? <TaskStatus status={issue} /> : done && <TaskStatus status="completed" />}
              <span>
                {issue === 'partial'
                  ? t('taskPartialResult', { success: 988, failed: 12, skipped: 0 })
                  : t('taskProgress', { processed: value * 10, total: 1000 })}
              </span>
            </>
          )}
          <span className="text-xs text-muted-foreground">{t('taskUpdatedAt')} 14:32</span>
          <progress className="sr-only" aria-label={t('processed')} value={value} max={100} />
          {issue && (
            <Button
              className="relative mt-2 rounded-full"
              size="sm"
              variant="outline"
              aria-expanded={showIssue}
              aria-controls={showIssue ? `${id}-issue` : undefined}
              onClick={() => setShowIssue(!showIssue)}
            >
              {showIssue ? copy.hideIssue : copy.showIssue}
            </Button>
          )}
        </div>
        <div
          aria-hidden
          className={cn(
            styles.number,
            compact && styles.compact,
            variant === 'level' && preview.level,
          )}
          data-variant={variant}
          data-percent={`${value}%`}
        >
          <span>{value}%</span>
          {!compact && <span>100%</span>}
        </div>
      </CardHeader>
      {issue && showIssue && (
        <CardContent id={`${id}-issue`} className="pb-5 text-sm">
          {issue === 'partial' ? copy.partialIssue : copy.failedIssue}
        </CardContent>
      )}
      <CardDisclosure id={id} open={open}>
        <CardContent className="pb-3">
          <ScanHistory compact={compact} />
        </CardContent>
      </CardDisclosure>
    </Card>
  );
}

function OverlayScanCard({ value, variant }: { value: number; variant: OverlayVariant }) {
  const t = useTranslations();
  const layoutId = useId();
  const [expanded, setExpanded] = useState(false);
  const anchor = useMemo(() => ({ layoutId, setExpanded }), [layoutId]);
  const reduced = useReducedMotion();
  return (
    <TaskAnchorContext value={anchor}>
      <Dialog>
        <div className="relative isolate">
          <m.div
            className="absolute inset-0 -z-10 border bg-card shadow-sm"
            layoutId={layoutId}
            style={{ borderRadius: 32 }}
            transition={morphTransition}
          />
          <m.div
            initial={false}
            animate={{ opacity: expanded ? 0 : 1 }}
            transition={{ duration: reduced ? 0 : 0.15 }}
          >
            <ScanCard variant={variant} value={value} />
          </m.div>
        </div>
        <DialogContent
          morphFrom="tasks"
          morphFrameClassName="bottom-1/2 translate-y-1/2"
          className="p-0"
        >
          <div
            className="relative isolate grid gap-4 overflow-clip px-6 pt-6"
            data-done={value === 100}
          >
            {variant === 'combinedOverlay' && <WaterLevel value={value} />}
            <DialogTitle>{t('scan')}</DialogTitle>
            <DialogDescription>
              {t('taskProgress', { processed: value * 10, total: 1000 })}
            </DialogDescription>
            <div
              aria-hidden
              className="overflow-clip text-right text-[min(23vw,6rem)] leading-none font-black tracking-tighter tabular-nums"
            >
              <span
                className={cn(
                  'bg-linear-to-b from-foreground to-transparent bg-clip-text text-transparent',
                  value === 100 && 'from-success',
                )}
              >
                {value}%
              </span>
            </div>
          </div>
          <div className="grid gap-4 border-t px-6 pt-4 pb-6">
            <ScanHistory />
          </div>
        </DialogContent>
      </Dialog>
    </TaskAnchorContext>
  );
}

export default function TaskPlayground() {
  const copy = labels[useLocale()];
  const [value, setValue] = useState(68);
  const [playing, setPlaying] = useState(false);
  const [replaying, setReplaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setValue(value + 1);
      if (value === 99) setPlaying(false);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [playing, value]);

  function replay() {
    setReplaying(true);
    setValue(0);
    setPlaying(true);
  }

  return (
    <section
      aria-labelledby="scan-preview"
      className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:px-8"
    >
      <h1 id="scan-preview" className="text-2xl font-semibold tracking-tight">
        {copy.title}
      </h1>
      <div className="flex flex-wrap items-center gap-3">
        <Slider
          className="min-w-24 flex-1"
          aria-label={copy.title}
          thumbValueTexts={[`${value}%`]}
          value={[value]}
          onValueChange={([next]) => {
            setPlaying(false);
            setValue(next);
          }}
        />
        <span className="w-11 text-right text-sm tabular-nums">{value}%</span>
        <Button
          className="rounded-full"
          size="sm"
          disabled={value === 100}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? copy.pause : copy.play}
        </Button>
        <Button className="rounded-full" size="sm" variant="outline" onClick={replay}>
          {copy.replay}
        </Button>
      </div>
      <div className="flex flex-wrap items-start justify-center gap-4 *:max-w-xl *:min-w-0 *:grow *:basis-80">
        <div className="flex flex-col gap-4">
          <ScanCard variant="digits" value={value} />
          <ScanCard variant="editorial" value={value} />
          <ScanCard variant="combined" value={value} />
          <ScanCard variant="compact" value={value} />
          <ScanCard variant="partial" value={replaying ? value : 100} />
        </div>
        <div className="flex flex-col gap-4">
          <ScanCard variant="level" value={value} />
          <OverlayScanCard variant="overlay" value={value} />
          <OverlayScanCard variant="combinedOverlay" value={value} />
          <ScanCard variant="failed" value={replaying ? Math.min(value, 42) : 42} />
        </div>
      </div>
    </section>
  );
}
