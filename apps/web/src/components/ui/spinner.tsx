import { LoaderCircle } from 'lucide-react';

export function Spinner() {
  return (
    <LoaderCircle
      data-slot="spinner"
      aria-hidden
      className="size-4 animate-spin motion-reduce:animate-none"
    />
  );
}
