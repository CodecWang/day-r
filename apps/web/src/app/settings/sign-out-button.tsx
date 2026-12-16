'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';

import { ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionButton } from '@/components/loading';
import { useSession } from '@/components/session';
import { errorKey } from '@/lib/error-message';

export function SignOutButton({ compact = false }: { compact?: boolean }) {
  const t = useTranslations();
  const { logout } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  function signOut() {
    setBusy(true);
    setError(null);
    logout().catch((reason) => {
      if (compact) toast.error(t(errorKey(reason)));
      else setError(reason);
      setBusy(false);
    });
  }

  return compact ? (
    <IconButton label={t('auth.logout')} onClick={signOut} disabled={busy}>
      <LogOut />
    </IconButton>
  ) : (
    <>
      <ActionButton
        className="min-h-11 justify-start rounded-full"
        variant="ghost"
        icon={LogOut}
        busy={busy}
        onClick={signOut}
      >
        {t('auth.logout')}
      </ActionButton>
      <ErrorNotice error={error} />
    </>
  );
}
