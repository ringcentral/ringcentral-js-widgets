import clsx from 'clsx';
import React from 'react';

import styles from './styles.scss';

type PresenceStatusIconProps = {
  className?: string;
  dndStatus?: string;
  userStatus?: string;
  presenceStatus?: string;
};
const PresenceStatusIcon: React.FC<PresenceStatusIconProps> = ({
  userStatus,
  dndStatus,
  presenceStatus,
  className,
}) => {
  return (
    <div
      className={clsx(
        styles.presence,
        // @ts-expect-error TS(2538): Type 'undefined' cannot be used as an index type.
        styles[presenceStatus || userStatus],
        // @ts-expect-error TS(2538): Type 'undefined' cannot be used as an index type.
        styles[dndStatus],
        className,
      )}
    >
      <div className={styles.presenceBar} />
    </div>
  );
};
PresenceStatusIcon.defaultProps = {
  className: undefined,
  dndStatus: undefined,
  userStatus: undefined,
  presenceStatus: undefined,
};
export default PresenceStatusIcon;
