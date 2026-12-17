'use client';

import { useTranslations } from 'next-intl';
import { Tabs } from 'radix-ui';
import { useState } from 'react';

import { FaceProgress } from '@/components/face-progress';
import { ErrorNotice } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useFaceAction, useFaceSettings } from '@/hooks/use-people';
import { faceModelSchema, requiresFaceReset, type FaceModel, type FaceSettings } from '@day-r/dto';

function ModelControls({ settings }: { settings: FaceSettings }) {
  const { systemAdmin } = useSession().user;
  const t = useTranslations('recognition');
  const common = useTranslations();
  const [model, setModel] = useState<FaceModel>(settings.model);
  const [confirm, setConfirm] = useState(false);
  const mutation = useFaceAction();
  const installed = settings.installed.includes(model);
  const busy = settings.busy || mutation.isPending;
  const resetRequired = requiresFaceReset(settings.active, model);
  const pending = mutation.isPending ? mutation.variables : undefined;
  const enable = (download: boolean) => mutation.mutate({ action: 'enable', model, download });
  return (
    <>
      <FaceProgress settings={settings} />
      <FieldGroup>
        <Field>
          <FieldLabel>{t('model')}</FieldLabel>
          <ToggleGroup
            type="single"
            variant="outline"
            className="max-w-full flex-wrap justify-start"
            value={model}
            aria-label={t('model')}
            onValueChange={(value) => {
              const choice = faceModelSchema.safeParse(value);
              if (choice.success) setModel(choice.data);
            }}
          >
            {(['buffalo_m', 'standard', 'light'] as const).map((choice) => (
              <ToggleGroupItem key={choice} value={choice}>
                {t(choice)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>
            {t(installed ? 'installed' : 'missing')} · {t('platform')}
          </FieldDescription>
          <FieldDescription>
            {t('source')}:{' '}
            {model === 'buffalo_m'
              ? 'InsightFace v0.7 · Buffalo_M (SCRFD-2.5GF + ResNet50)'
              : 'OpenCV Zoo @ 48b10fa · YuNet 2023mar (MIT) + SFace 2021dec (Apache-2.0)'}
          </FieldDescription>
          {model === 'buffalo_m' && <FieldDescription>{t('researchOnly')}</FieldDescription>}
          <FieldDescription>{t('offline')}</FieldDescription>
          <ul className="list-inside list-disc text-sm wrap-anywhere">
            <li>
              {model === 'buffalo_m'
                ? 'det_2.5g.onnx · 3.3 MB'
                : 'face_detection_yunet_2023mar.onnx · 233 KB'}
            </li>
            <li>
              {model === 'buffalo_m'
                ? 'w600k_r50.onnx · 174.4 MB'
                : model === 'standard'
                  ? 'face_recognition_sface_2021dec.onnx · 38.7 MB'
                  : 'face_recognition_sface_2021dec_int8.onnx · 9.9 MB'}
            </li>
          </ul>
          {settings.active && settings.active !== model && (
            <FieldDescription>{t(resetRequired ? 'resetRequired' : 'rebuild')}</FieldDescription>
          )}
        </Field>
      </FieldGroup>
      <div className="flex flex-wrap gap-2">
        <ActionButton
          className="rounded-full"
          busy={pending?.action === 'enable' && !pending.download}
          disabled={busy || resetRequired}
          onClick={() => enable(false)}
        >
          {t(installed ? 'enable' : 'verify')}
        </ActionButton>
        {systemAdmin && (!installed || settings.error) && (
          <ActionButton
            busy={pending?.action === 'enable' && pending.download}
            className="rounded-full"
            variant="outline"
            disabled={busy || resetRequired}
            onClick={() => enable(true)}
          >
            {t('download')}
          </ActionButton>
        )}
        {settings.enabled && (
          <ActionButton
            busy={pending?.action === 'disable'}
            className="rounded-full"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ action: 'disable' })}
          >
            {t('disable')}
          </ActionButton>
        )}
      </div>
      {!confirm && <ErrorNotice error={mutation.error} />}
      <Separator />
      <p className="text-sm text-muted-foreground">{t('retention')}</p>
      <div className="flex flex-wrap gap-2">
        <Dialog
          open={confirm}
          onOpenChange={(open) => {
            if (!mutation.isPending) {
              mutation.reset();
              setConfirm(open);
            }
          }}
        >
          <DialogTrigger asChild>
            <Button className="rounded-full" variant="destructive" disabled={mutation.isPending}>
              {t('clear')}
            </Button>
          </DialogTrigger>
          <DialogContent morphFrom="shell">
            <DialogHeader>
              <DialogTitle>{t('clear')}</DialogTitle>
              <DialogDescription>{t('clearHint')}</DialogDescription>
            </DialogHeader>
            <ErrorNotice error={mutation.error} />
            <DialogFooter>
              <DialogClose asChild>
                <Button className="rounded-full" variant="ghost" disabled={mutation.isPending}>
                  {common('cancel')}
                </Button>
              </DialogClose>
              <ActionButton
                busy={pending?.action === 'clear'}
                className="rounded-full"
                variant="destructive"
                disabled={mutation.isPending}
                onClick={() =>
                  mutation.mutate({ action: 'clear' }, { onSuccess: () => setConfirm(false) })
                }
              >
                {t('clear')}
              </ActionButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {systemAdmin && !settings.enabled && (
          <ActionButton
            busy={pending?.action === 'uninstall'}
            className="rounded-full"
            variant="outline"
            disabled={busy}
            onClick={() => mutation.mutate({ action: 'uninstall' })}
          >
            {t('uninstall')}
          </ActionButton>
        )}
      </div>
    </>
  );
}

export default function AIModelsPage() {
  const settings = useFaceSettings();
  const t = useTranslations();
  return (
    <section className="flex flex-col gap-6" aria-labelledby="ai-models-title">
      <h2 id="ai-models-title" className="text-xl font-medium">
        {t('aiModels')}
      </h2>
      <Tabs.Root defaultValue="recognition" className="flex flex-col gap-6">
        <Tabs.List
          aria-labelledby="ai-models-title"
          className="flex w-fit max-w-full rounded-full bg-muted p-1"
        >
          {(['recognition', 'semantic'] as const).map((value) => (
            <Tabs.Trigger key={value} value={value} asChild>
              <Button
                variant="ghost"
                className="h-auto min-h-9 rounded-full whitespace-normal data-[state=active]:bg-background data-[state=active]:shadow-xs"
              >
                {t(value === 'recognition' ? 'recognition.title' : 'semanticUnderstanding')}
              </Button>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content
          value="recognition"
          forceMount
          className="flex flex-col gap-6 data-[state=inactive]:hidden"
        >
          <p className="text-sm text-muted-foreground">{t('recognition.privacy')}</p>
          {settings.isPending && <SectionSkeleton />}
          <ErrorNotice error={settings.error} retry={() => void settings.refetch()} />
          {settings.data && <ModelControls settings={settings.data} />}
        </Tabs.Content>
        <Tabs.Content value="semantic" />
      </Tabs.Root>
    </section>
  );
}
