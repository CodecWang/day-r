'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionButton } from '@/components/loading';
import { useSession } from '@/components/session';

export function SignOutButton({ compact = false }: { compact?: boolean }) {
  const t = useTranslations();
  const { logout } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  function signOut() {
    setBusy(true);
    setError(null);
    logout().catch((reason) => {
      setError(reason);
      setBusy(false);
    });
  }

  return (
    <>
      {compact ? (
        <IconButton label={t('auth.logout')} disabled={busy} onClick={signOut}>
          <LogOut />
        </IconButton>
      ) : (
        <ActionButton
          className="min-h-11 justify-start rounded-full"
          variant="ghost"
          icon={LogOut}
          busy={busy}
          onClick={signOut}
        >
          {t('auth.logout')}
        </ActionButton>
      )}
      <ErrorNotice error={error} />
    </>
  );
}
