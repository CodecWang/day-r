import type { useFormatter } from 'next-intl';

export function formatFileSize(bytes: number, format: ReturnType<typeof useFormatter>) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let index = 0;
  while (bytes >= 1000 && index < units.length - 1) {
    bytes /= 1000;
    index++;
  }
  return `${format.number(bytes, { maximumFractionDigits: 2 })} ${units[index]}`;
}
