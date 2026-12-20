#include <libheif/heif.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static void check(struct heif_error error) {
  if (error.code != heif_error_Ok) {
    fprintf(stderr, "%s\n", error.message);
    exit(EXIT_FAILURE);
  }
}

int main(int argc, char **argv) {
  if (argc == 2 && strcmp(argv[1], "--check") == 0) {
    if (!heif_have_decoder_for_format(heif_compression_HEVC)) {
      fputs("Missing HEVC decoder\n", stderr);
      return EXIT_FAILURE;
    }
    printf("libheif %s\n", heif_get_version());
    return EXIT_SUCCESS;
  }
  if (argc != 3) {
    fputs("Usage: dayr-heic FILE WIDTHxHEIGHT\n", stderr);
    return EXIT_FAILURE;
  }

  struct heif_context *context = heif_context_alloc();
  if (!context) return EXIT_FAILURE;
  check(heif_context_read_from_file(context, argv[1], NULL));
  struct heif_image_handle *primary;
  check(heif_context_get_primary_image_handle(context, &primary));
  int width = heif_image_handle_get_width(primary);
  int height = heif_image_handle_get_height(primary);
  char dimensions[32];
  snprintf(dimensions, sizeof dimensions, "%dx%d", width, height);
  if (width <= 0 || height <= 0 || (int64_t)width * height > 100000000 ||
      strcmp(dimensions, argv[2]) != 0) {
    fputs("Unexpected HEIC dimensions\n", stderr);
    return EXIT_FAILURE;
  }

  struct heif_image *image;
  check(heif_decode_image(primary, &image, heif_colorspace_RGB,
                          heif_chroma_interleaved_RGBA, NULL));
  size_t stride;
  const uint8_t *pixels = heif_image_get_plane_readonly2(image, heif_channel_interleaved, &stride);
  size_t row = (size_t)width * 4;
  if (!pixels || stride < row || heif_image_get_primary_width(image) != width ||
      heif_image_get_primary_height(image) != height) {
    fputs("Incomplete HEIC image\n", stderr);
    return EXIT_FAILURE;
  }
  // The decoded plane can have alignment padding between rows.
#ifdef _WIN32
  if (_setmode(_fileno(stdout), _O_BINARY) == -1) return EXIT_FAILURE;
#endif
  for (int y = 0; y < height; ++y) {
    if (fwrite(pixels + y * stride, 1, row, stdout) != row) return EXIT_FAILURE;
  }
  heif_image_release(image);
  heif_image_handle_release(primary);
  heif_context_free(context);
  return fflush(stdout) == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
