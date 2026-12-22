import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { HourglassMd } from '@ringcentral/spring-icon';
import { Button, Icon } from '@ringcentral/spring-ui';
import React from 'react';

import i18n from './i18n';

const BUSINESS_SMS_BOOSTER_URL =
  'https://support.ringcentral.com/article-v2/using-business-sms-booster-licenses.html?brand=RingCentral&product=RingEX&language=en_US';

export interface CompanyTemplatePromotionProps {
  canPurchase: boolean;
}

export const CompanyTemplatePromotion: React.FunctionComponent<
  CompanyTemplatePromotionProps
> = ({ canPurchase }) => {
  const { t } = useLocale(i18n);

  const handleLearnMore = () => {
    window.open(BUSINESS_SMS_BOOSTER_URL, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className="flex h-full flex-col items-center justify-center overflow-auto px-4 text-center"
      data-sign="companyTemplatePromotion"
    >
      <Icon
        size="xlarge"
        symbol={HourglassMd}
        className="text-neutral-b3 py-4"
      />
      <div
        className="typography-mainText text-neutral-b1 font-medium"
        data-sign="companyTemplatePromotionTitle"
      >
        {t('promotionTitleBefore')}
        <strong>{t('promotionTitleFeature')}</strong>
        {t('promotionTitleAfter')}
      </div>
      <div
        className="typography-descriptor mt-3 text-neutral-b2"
        data-sign="companyTemplatePromotionDescription"
      >
        {canPurchase ? (
          <>
            {t('promotionAdminDescriptionBefore')}
            <strong>{t('promotionAdminDescriptionFeature')}</strong>
            {t('promotionAdminDescriptionAfter')}
          </>
        ) : (
          t('promotionUserDescription')
        )}
      </div>
      <Button
        className="my-4"
        variant={canPurchase ? 'contained' : 'outlined'}
        size="medium"
        data-sign="companyTemplatePromotionLearnMore"
        onClick={handleLearnMore}
      >
        {t('learnMore')}
      </Button>
    </div>
  );
};
