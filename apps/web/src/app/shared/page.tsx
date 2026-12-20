import { Suspense } from 'react';

import { SharedPage } from '@/components/shared-page';

export default function SharedAlbumPage() {
  return (
    <Suspense>
      <SharedPage />
    </Suspense>
  );
}
