import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { openFaceEngine, type DetectedFace } from '../src/face-engine.ts';
import { FaceGroups } from '../src/face-groups.ts';

const [dataRoot, folder, model = 'standard'] = process.argv.slice(2);
if (model !== 'standard' && model !== 'light' && model !== 'buffalo_m')
  throw new Error('Unknown face model');
if (!dataRoot || !folder) throw new Error('Expected APP_DATA_ROOT and a labeled photo directory');
const directory = resolve(folder);
const files = (await readdir(directory, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.(jpe?g|png|webp|avif)$/i.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .sort();
if (
  new Set(files.map(dirname)).size < 2 ||
  files.some((file) => dirname(dirname(file)) !== directory)
) {
  throw new Error('Use at least two identity folders with no photos at the root');
}

type Photo = { label: string; faces: DetectedFace[] };

function evaluate(photos: Photo[], groups: FaceGroups) {
  const predictions: { label: string; id: string }[] = [];
  let next = 0;
  let correct = 0;
  let predicted = 0;
  let expected = 0;
  for (const { label, faces } of photos) {
    const occupied = new Set<string>();
    const primary = faces.reduce<DetectedFace | undefined>(
      (best, face) => (!best || face.width * face.height > best.width * best.height ? face : best),
      undefined,
    );
    for (const face of faces) {
      const id = groups.match(face, occupied) ?? String(next++);
      occupied.add(id);
      groups.add(id, face);
      if (face !== primary) continue;
      for (const previous of predictions) {
        if (previous.label === label) expected++;
        if (previous.id === id) {
          predicted++;
          if (previous.label === label) correct++;
        }
      }
      predictions.push({ label, id });
    }
  }
  return {
    groups: next,
    primaryGroups: new Set(predictions.map((p) => p.id)).size,
    correct,
    predicted,
    expected,
    precision: predicted ? correct / predicted : null,
    recall: expected ? correct / expected : null,
  };
}

const engine = await openFaceEngine(dataRoot, model, false);
try {
  const start = performance.now();
  const photos: Photo[] = [];
  for (const file of files) photos.push({ label: dirname(file), faces: await engine.detect(file) });
  console.log(
    JSON.stringify(
      {
        photos: photos.length,
        detectedPhotos: photos.filter((photo) => photo.faces.length).length,
        faces: photos.reduce((sum, photo) => sum + photo.faces.length, 0),
        elapsedMs: Math.round(performance.now() - start),
        model,
        forward: evaluate(photos, new FaceGroups(model)),
        reverse: evaluate([...photos].reverse(), new FaceGroups(model)),
      },
      null,
      2,
    ),
  );
} finally {
  await engine.close();
}
