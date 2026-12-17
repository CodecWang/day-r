import type { FaceProfile } from './face-engine-models.ts';

type Sample = { vector: Float32Array; quality: number };

function similarity(a: Float32Array, b: Float32Array) {
  if (a.length !== b.length) throw new Error('Incompatible face vectors');
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export class FaceGroups {
  private readonly samples = new Map<string, Sample[]>();
  readonly referenceQuality: number;
  private readonly buffalo: boolean;

  constructor(profile: FaceProfile = 'standard') {
    this.buffalo = profile === 'buffalo_m';
    this.referenceQuality = this.buffalo ? 0.6 : 0.9;
  }

  add(personId: string, sample: Sample) {
    if (sample.quality < this.referenceQuality) return;
    const group = this.samples.get(personId) ?? [];
    group.push({ quality: sample.quality, vector: sample.vector });
    group.sort((a, b) => b.quality - a.quality);
    // Drop the less confident member of the most redundant pair before losing a distinct view.
    let closest = -Infinity;
    let redundant = -1;
    for (let i = 1; i < group.length; i++) {
      for (let j = 0; j < i; j++) {
        const score = similarity(group[i].vector, group[j].vector);
        if (score > closest) {
          closest = score;
          redundant = i;
        }
      }
    }
    if (closest >= 0.85 || group.length > 6) group.splice(redundant, 1);
    this.samples.set(personId, group);
  }

  match({ vector, quality }: Sample, occupied: Set<string>) {
    let best = -1;
    let second = -1;
    let winner: string | undefined;
    for (const [personId, group] of this.samples) {
      let score = -1;
      for (const sample of group) {
        score = Math.max(score, similarity(vector, sample.vector));
      }
      if (score > best) {
        second = best;
        best = score;
        winner = personId;
      } else second = Math.max(second, score);
    }
    // Never fall through to the runner-up when the best person is already in the photo.
    const threshold = this.buffalo
      ? quality >= this.referenceQuality
        ? 0.38
        : 0.45
      : quality >= 0.85
        ? 0.5
        : 0.55;
    return winner && !occupied.has(winner) && best >= threshold && best - second >= 0.08
      ? winner
      : undefined;
  }
}
