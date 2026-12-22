import clsx from 'clsx';
import React from 'react';

import styles from './styles.scss';

type BadgeProps = {
  children?: React.ReactNode;
  onClick?: (...args: any[]) => any;
  className?: string;
  name: string;
  dataSign?: string;
};
const Badge: React.FC<BadgeProps> = ({
  className,
  name,
  children,
  onClick,
  dataSign,
}) => {
  return (
    <div
      data-sign={dataSign}
      title={name}
      className={clsx(styles.root, className)}
      onClick={onClick}
    >
      {children}
    </div>
  );
};
Badge.defaultProps = {
  className: undefined,
  name: undefined,
  onClick: () => null,
};
export default Badge;
