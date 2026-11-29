import { getGenerativeModel, InferenceMode, InferenceSource, type AI, type GenerativeModel, type Part } from 'firebase/ai';
import { deviceCreateOptions } from './device.js';
import type { InlineImage, ModelBackend, ModelHandle, ModelReply, Where } from './router.js';
import { SCHEMAS, toConstraint, type SchemaKey } from './schemas.js';

const sourceOf = (s: string | undefined): Where | null =>
  s === InferenceSource.ON_DEVICE ? 'device' : s === InferenceSource.IN_CLOUD ? 'cloud' : null;

const toPart = (p: string | InlineImage): string | Part => (typeof p === 'string' ? p : { inlineData: { data: p.base64, mimeType: p.mimeType } });

/**
 * Builds Firebase AI Logic models. Pass A is `ONLY_ON_DEVICE` and Pass B is `ONLY_IN_CLOUD`, always.
 * The same schema object feeds the cloud `responseSchema`; the on-device `responseConstraint` is the
 * same schema as plain JSON Schema.
 */
export function firebaseBackend(ai: AI): ModelBackend {
  const cache = new Map<string, GenerativeModel>();

  function build(mode: InferenceMode, schemaKey: SchemaKey, withImage: boolean, cloudModel: string): GenerativeModel {
    const schema = SCHEMAS[schemaKey]();
    return getGenerativeModel(ai, {
      mode,
      inCloudParams: {
        model: cloudModel,
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema },
      },
      onDeviceParams: {
        createOptions: deviceCreateOptions(withImage),
        promptOptions: { responseConstraint: toConstraint(schema) },
      },
    });
  }

  return {
    model(where, schemaKey, withImage, cloudModel): ModelHandle {
      const key = `${where}|${schemaKey}|${withImage}|${cloudModel}`;
      let m = cache.get(key);
      if (!m) {
        m = build(where === 'device' ? InferenceMode.ONLY_ON_DEVICE : InferenceMode.ONLY_IN_CLOUD, schemaKey, withImage, cloudModel);
        cache.set(key, m);
      }
      const model = m;
      return {
        async generate(parts): Promise<ModelReply> {
          const result = await model.generateContent(parts.map(toPart));
          const response = result.response;
          return { text: response.text(), source: sourceOf(response.inferenceSource) };
        },
      };
    },

    /** Starts the model download. Chrome only allows this from a user gesture, so call it from a click handler. */
    prepareDevice(cloudModel, onProgress) {
      // A PREFER_ON_DEVICE model is the documented way to initialise the device model.
      return build(InferenceMode.PREFER_ON_DEVICE, 'extraction', true, cloudModel).initializeDeviceModel(onProgress);
    },
  };
}
