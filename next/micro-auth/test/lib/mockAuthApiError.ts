import type { ApiError } from '@ringcentral/sdk';

import type {
  AuthErrorConfig,
  ResponseErrorInfo,
} from '../../src/app/services';

export interface ExampleData {
  requestUrl?: string;
  responseBody: { errors: ResponseErrorInfo[] };
  matches: AuthErrorConfig[];
}

export const makeApiError = (
  responseBody: { errors: ResponseErrorInfo[] },
  requestUrl?: string,
) => {
  return {
    request: {
      // url: requestUrl,
    },
    response: {
      url: requestUrl,
      clone: () => ({
        json: () => responseBody,
      }),
    },
  } as any as ApiError;
};
