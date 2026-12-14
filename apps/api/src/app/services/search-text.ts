export function normalizeTagName(name: string) {
  return name.toLowerCase().normalize('NFC');
}

export function literalLike(text: string) {
  return text.replace(/[\\%_]/g, '\\$&');
}
