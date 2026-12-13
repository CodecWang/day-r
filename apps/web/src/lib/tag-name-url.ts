export function parseTagNameList(values: string[]): string[] | null {
  const names: string[] = [];

  for (const value of values) {
    let name = '';
    let escaped = false;
    for (const character of value) {
      if (escaped) {
        if (character !== ',' && character !== '\\') return null;
        name += character;
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === ',') {
        names.push(name);
        name = '';
      } else {
        name += character;
      }
    }
    if (escaped) return null;
    names.push(name);
  }

  return names;
}

export function encodeTagNameList(names: string[]) {
  return names.map((name) => name.replaceAll('\\', '\\\\').replaceAll(',', '\\,')).join(',');
}

export function tagNameSearchValue(names: string[]) {
  return encodeURIComponent(encodeTagNameList(names)).replaceAll('%2C', ',');
}
