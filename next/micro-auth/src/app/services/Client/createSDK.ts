import { removeSDKNonISO8859Chars } from '@ringcentral-integration/core';
import type { BrandConfig } from '@ringcentral-integration/micro-core/src/app/services';
import { SDK, type SDKOptions } from '@ringcentral/sdk';

/**
 * Creates an instance of the RingCentral SDK with the provided configuration and brand information.
 *
 * This function sanitizes the SDK configuration and uses the fallback brand configuration only when
 * no brandId is already defined in the SDK configuration.
 *
 * https://wiki_domain/display/Arch/Entry+Point+Discovery
 *  If a client is designed to work with multiple brands it MUST NOT send any brandId when calling Discovery API if the user account it is going to work with is still unknown.
 *  The only case when brandId MAY BE sent is when the app is designed for some particular (partner) brand only and cannot work with accounts from other brands.
 *
 * @param {SDKOptions} sdkConfig - The configuration options for the RingCentral SDK.
 * @param {BrandConfig | undefined} fallbackBrandConfig - The fallback brand configuration used when the SDK configuration has no brandId. If the brand code is 'rc', brandId will be undefined.
 * @returns {SDK} An instance of the RingCentral SDK initialized with the given configuration.
 */
export const createSDK = (
  sdkConfig: SDKOptions,
  fallbackBrandConfig: BrandConfig | undefined,
): SDK => {
  const config = removeSDKNonISO8859Chars(sdkConfig);

  if (
    fallbackBrandConfig &&
    // Only set the brandId if it is not already defined in the config
    config.brandId === undefined
  ) {
    config.brandId =
      // for rc brand we allow all brandIds, otherwise set the specific brandId
      fallbackBrandConfig.code === 'rc'
        ? undefined
        : fallbackBrandConfig.id;
  }

  return new SDK(config);
};
