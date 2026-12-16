'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { ActionButton } from '@/components/loading';
import { useSession } from '@/components/session';

export function SignOutButton() {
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
