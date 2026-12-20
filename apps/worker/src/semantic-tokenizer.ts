// cn-clip 1.6.0 BasicTokenizer separates these CJK blocks, not all Han script.
const chinese =
  /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{2a6df}\u{2a700}-\u{2ceaf}\u{2f800}-\u{2fa1f}]/gu;

function wordPieces(word: string, vocabulary: Map<string, number>) {
  const chars = Array.from(word);
  if (chars.length > 200) return [100];
  const pieces: number[] = [];
  let start = 0;
  while (start < chars.length) {
    let end = chars.length;
    while (end > start) {
      const candidate = (start ? '##' : '') + chars.slice(start, end).join('');
      const id = vocabulary.get(candidate);
      if (id !== undefined) {
        pieces.push(id);
        break;
      }
      end--;
    }
    // A failed suffix makes the entire word [UNK].
    if (end === start) return [100];
    start = end;
  }
  return pieces;
}

export function createTokenizer(vocab: string) {
  const vocabulary = new Map(vocab.split('\n').map((token, index) => [token.trim(), index]));
  return (query: string) => {
    const words = query
      .replace(/[\t\r\n]/g, ' ')
      .replace(/[\p{Cc}\p{Cf}\ufffd]/gu, '')
      .replace(chinese, ' $& ')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Mn}/gu, '')
      .replace(/[!-/:-@[-`{-~\p{P}]/gu, ' $& ')
      .split(/\s+/u);
    const ids = new BigInt64Array(52);
    ids[0] = 101n; // [CLS]
    let index = 1;
    for (const word of words) {
      for (const id of wordPieces(word, vocabulary)) {
        ids[index++] = BigInt(id);
        if (index === 51) break;
      }
      if (index === 51) break;
    }
    ids[index] = 102n; // [SEP]
    return ids;
  };
}
