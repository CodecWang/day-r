# Third-party notices

Dayℝ's [AGPL-3.0-only license](LICENSE) does not replace the licenses of
third-party software, model weights or data. This guide identifies selected
components and their upstream notices. It is not a complete dependency inventory.

## Application and container

- JavaScript and native dependencies retain their respective licenses.
  Consult the `pnpm-lock.yaml` in the matching source revision for resolved
  versions and the distributed packages for copyright, LICENSE and NOTICE files.
- The HEIC helper links to [libheif](https://github.com/strukturag/libheif)
  and the runtime image installs its [libde265](https://github.com/strukturag/libde265/libde265)
  decoder plugin. See `/usr/share/doc/libheif1/copyright` and the corresponding
  Debian package copyright files under `/usr/share/doc/` for library and codec terms.
  The [Node.js base image](https://github.com/nodejs/docker-node) and its system
  packages also have separate terms.

## Optional model downloads

Model weights are installed separately from the application.

| Resource | Source and notices |
| --- | --- |
| YuNet face detector | OpenCV Zoo, [MIT](https://github.com/opencv/opencv_zoo/blob/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet/LICENSE) |
| SFace recognition models (standard and int8) | OpenCV Zoo, [Apache-2.0](https://github.com/opencv/opencv_zoo/blob/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_recognition_sface/LICENSE) |
| Chinese-CLIP RN50 | [OFA-Sys checkpoint](https://huggingface.co/OFA-Sys/chinese-clip-rn50/tree/717ba215769231e53b9b7c6b9d329b9cc5944418), Apache-2.0. Dayℝ converted it to separate ONNX image and text encoders. |
| Chinese vocabulary | [BERT base Chinese](https://huggingface.co/google-bert/bert-base-chinese), Apache-2.0, unchanged |

The [RN50 release](https://github.com/CodecWang/day-r/releases/tag/model-rn50-v1)
includes `LICENSE-2.0.txt` and `MIT-LICENSE.txt` with the export credits.
Retain applicable notices if redistributing model files.

## Maps and boundaries

- OpenStreetMap data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
  ODbL 1.0. [OpenTopoMap](https://opentopomap.org/about) also credits SRTM
  and licenses its map style under CC BY-SA 3.0.
- Offline basemaps use Protomaps extracts. Waylura packages also credit
  ESA WorldCover (CC BY 4.0) and Natural Earth.
- [geoBoundaries](https://www.geoboundaries.org/) packages include region-specific
  source credits. Preserve the selected package's attribution and review its
  terms before redistribution. Custom tiles and imported data are subject to
  their providers' terms, including any restrictions on bulk downloads.
