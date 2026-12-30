# Self-hosted moderation model (wave 3)

Loaded only when someone posts a photo, video, reel, story or music cover (nsfw-check.js), never from a CDN.

- `tf.min.js`: TensorFlow.js 4.22.0 (Apache-2.0, LICENSE-tfjs.txt), 1.47 MB (about 400 KB gzipped).
- `nsfw/model.json` + `nsfw/group1-shard1of1.bin`: NSFWJS 4.4.0 MobileNetV2 (224x224, uint8-quantized) layers model (MIT, nsfw/LICENSE-nsfwjs.txt),
  118 KB + 2.62 MB. Extracted from the npm package's bundled model files. Classes: Drawing, Hentai, Neutral, Porn, Sexy.

Total download the first time someone posts: about 4.2 MB (cached for 30 days after). The server never runs the model.
