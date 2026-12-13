// Loads the Basic Pitch model from public/models/basic-pitch for tests in Node (W6 part 2).
import * as tf from '@tensorflow/tfjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const MODEL_DIR = resolve(__dirname, '../../../public/models/basic-pitch');

let cached: Promise<tf.GraphModel> | null = null;

export function loadTestModel(): Promise<tf.GraphModel> {
  if (cached) return cached;
  const json = JSON.parse(readFileSync(resolve(MODEL_DIR, 'model.json'), 'utf8'));
  const bin = readFileSync(resolve(MODEL_DIR, 'group1-shard1of1.bin'));
  const handler: tf.io.IOHandler = {
    load: async () => ({
      modelTopology: json.modelTopology,
      format: json.format,
      generatedBy: json.generatedBy,
      convertedBy: json.convertedBy,
      signature: json.signature,
      userDefinedMetadata: json.userDefinedMetadata,
      weightSpecs: json.weightsManifest.flatMap((g: { weights: tf.io.WeightsManifestEntry[] }) => g.weights),
      weightData: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength),
    }),
  };
  cached = tf.setBackend('cpu').then(() => tf.loadGraphModel(handler));
  return cached;
}
