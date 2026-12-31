import { UNAVAILABLE_MARKER_V2 } from './piiV2';

export const safeStringify = (
  value: unknown,
  replacer?: (key: string, value: unknown) => unknown,
) => {
  try {
    return JSON.stringify(value, replacer);
  } catch {
    if (Array.isArray(value)) {
      // Retry each param so one non-serializable value cannot drop its siblings.
      return JSON.stringify(
        value.map((item) => {
          try {
            return JSON.parse(JSON.stringify(item, replacer));
          } catch {
            return UNAVAILABLE_MARKER_V2;
          }
        }),
      );
    }

    return JSON.stringify(UNAVAILABLE_MARKER_V2);
  }
};
