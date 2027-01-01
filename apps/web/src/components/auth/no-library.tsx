import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { changeLibrary } from '@/lib/api/libraries';

import { ErrorNotice } from '../feedback';
import { ActionButton } from '../loading';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../ui/card';
import { Field, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';

export function NoLibrary({
  username,
  onCreated,
  logout,
}: {
  username: string;
  onCreated: () => void;
  logout: () => Promise<void>;
}) {
  const t = useTranslations();
  const create = useMutation({ mutationFn: changeLibrary, onSuccess: onCreated });
  const signOut = useMutation({ mutationFn: logout });
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{username}</CardTitle>
        <CardDescription>{t('auth.noLibrary')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          id="create-library"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate({ name: String(new FormData(event.currentTarget).get('name')).trim() });
          }}
        >
          <Field>
            <FieldLabel htmlFor="library-name">{t('libraries.name')}</FieldLabel>
            <Input id="library-name" name="name" required maxLength={64} pattern=".*\S.*" />
          </Field>
          <ErrorNotice error={create.error ?? signOut.error} />
        </form>
      </CardContent>
      <CardFooter className="flex flex-wrap justify-between gap-2">
        <ActionButton
          variant="ghost"
          busy={signOut.isPending}
          disabled={create.isPending}
          onClick={() => signOut.mutate()}
        >
          {t('auth.logout')}
        </ActionButton>
        <ActionButton
          type="submit"
          form="create-library"
          busy={create.isPending}
          disabled={signOut.isPending}
        >
          {t('libraries.create')}
        </ActionButton>
      </CardFooter>
    </Card>
  );
}
