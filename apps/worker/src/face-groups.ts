type Sample = { vector: Float32Array; quality: number };

export class FaceGroups {
  private readonly samples = new Map<string, Sample[]>();

  add(personId: string, sample: Sample) {
    const group = this.samples.get(personId) ?? [];
    group.push({ quality: sample.quality, vector: sample.vector });
    group.sort((a, b) => b.quality - a.quality);
    this.samples.set(personId, group.slice(0, 3));
  }

  match(vector: Float32Array, occupied: Set<string>) {
    let best = -1;
    let second = -1;
    let winner: string | undefined;
    for (const [personId, group] of this.samples) {
      let score = -1;
      for (const sample of group) {
        if (sample.vector.length !== vector.length) throw new Error('Incompatible face vectors');
        let dot = 0;
        for (let i = 0; i < vector.length; i++) dot += vector[i] * sample.vector[i];
        score = Math.max(score, dot);
      }
      if (score > best) {
        second = best;
        best = score;
        winner = personId;
      } else second = Math.max(second, score);
    }
    // Never fall through to the runner-up when the best person is already in the photo.
    return winner && !occupied.has(winner) && best >= 0.55 && best - second >= 0.08
      ? winner
      : undefined;
  }
}
