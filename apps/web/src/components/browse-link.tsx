'use client';

import Link from 'next/link';
import { useContext } from 'react';

import { SearchFilterContext } from '@/lib/photo-search';

export function BrowseLink({
  href,
  returnKey = href,
  ...props
}: Omit<React.ComponentProps<typeof Link>, 'href' | 'onNavigate'> & {
  href: string;
  returnKey?: string;
}) {
  const navigation = useContext(SearchFilterContext);
  return (
    <Link
      {...props}
      href={href}
      data-return-key={returnKey}
      onNavigate={() => navigation?.markCollectionEntry(href, returnKey)}
    />
  );
}
