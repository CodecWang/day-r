# RN50: deciding when to return no photos

The [earlier pilot](2026-12-19-clip.md) measured ranking, not rejection.
Keeping the top 200 always returned all 144 photos. This experiment measures
the actual displayed set, including empty searches, rather than precision at
a fixed rank.

## Method

Use the same 144 authorized JPEGs and provisional labels (13 concepts).
The production RN50 encoder reads 320 px AVIF previews and packs normalized
image vectors as signed bytes with a per-image Float32 scale. For each
normalized text vector, compute the scaled dot products with all visible
candidates, order by score descending then photo ID ascending, retain up
to 200, and call [semanticMatches](../../../apps/api/src/app/services/semantic-relevance.ts).
Count each returned photo once per query. Precision = total correct / total
returned, recall = total correct / total labeled positives. Include absent
queries in the precision denominator. No user photos, filenames, vectors
or private index mappings are shipped.

Calibration used three Chinese descriptions and one English description per
concept (316 labeled pairs). In addition to the original four absent animals,
test 20 more absent subjects including aircraft, a spaceship, volcanoes,
fireworks, a sailboat and a birthday cake. The labels were assigned from
small thumbnails; some broad descriptions have ambiguous negatives.

| Policy                             | Correct / returned | Precision | Recall | Absent queries returning zero | Present queries returning zero |
| ---------------------------------- | -----------------: | --------: | -----: | ----------------------------: | -----------------------------: |
| Top 200 only                       |        316 / 10944 |      2.9% |   100% |                          0/24 |                           0/52 |
| Score ≥ 0.49                       |          256 / 403 |     63.5% |  81.0% |                         14/24 |                           0/52 |
| Default                            |          244 / 342 |     71.3% |  77.2% |                         23/24 |                           4/52 |
| Expanded, including strong matches |          298 / 949 |     31.4% |  94.3% |                          2/24 |                           0/52 |

Default requires a peak score of at least 0.51. Keep scores within 0.06
of the peak, clamping the cutoff to [0.49, 0.52]. A 0.50 peak gate gave
79.4% recall but rejected only 19/24 absent queries. Prefer fewer false
positives on first display. The optional broader set uses a 0.09 margin
and [0.47, 0.49] cutoff without the peak gate. The bounds prevent both
unconditional top-K results and a single outlier hiding the rest. These
scores are not probabilities and must be recalibrated for a new model.

| Query      | Correct / default | Correct / expanded |
| ---------- | ----------------: | -----------------: |
| 狗狗       |               6/7 |               6/12 |
| 猫         |               8/8 |              10/16 |
| 企鹅       |               0/0 |                0/0 |
| 宇宙飞船   |               0/0 |                0/2 |
| 城市天际线 |               0/0 |               5/17 |
| 火山       |               0/6 |                0/8 |

After choosing the cutoffs, rerun with the database vectors and 26 new
phrases: one Chinese synonym per concept (e.g. 小狗, 远山, 林间的小路)
and 13 absent queries (e.g. 袋鼠, 潜水艇, 冰激凌). Default: 64/87 correct
(73.6% precision, 81.0% recall), 11/13 absent queries empty. Expanded:
76/257 correct (29.6% precision, 96.2% recall), 1/13 absent queries empty.
These are new phrases, not an independent library. Larger libraries have
more chances for accidental high scores; very small filtered sets can lose
good matches at the peak gate. Do not automatically apply tags.

## Import timing

One Apple M5 Pro run, local MySQL 8.4 and Redis containers, native Node CPU
worker, RN50 already enabled. Submit a new source through the scan queue and
poll task states at 200 ms intervals. All 144 photos scanned in about 13.0 s.
The independent semantic task completed at 16.2 s from submission, 144/144
indexed, no failures. This is not a controlled throughput comparison or NAS
estimate. The importer never awaits inference; shared hardware still has
finite resources. Replaying the API queries above returned the same counts.
