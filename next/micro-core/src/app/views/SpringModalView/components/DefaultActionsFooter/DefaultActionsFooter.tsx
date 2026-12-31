import { Button, DialogActions } from '@ringcentral/spring-ui';
import React, { type ComponentProps, FunctionComponent } from 'react';

import { useModalItemView } from '../../../ModalView/ModalItemView/contexts';

type SpringButtonProps = ComponentProps<typeof Button>;
type SpringDialogActionsProps = ComponentProps<typeof DialogActions>;

export const DefaultActionsFooter: FunctionComponent<{}> = () => {
  const {
    props: {
      ActionsProps,
      cancelButtonText,
      onConfirm,
      onCancel,
      childrenSize,
      loading,
      cancelButtonProps,
      confirmButtonText,
      confirmButtonProps,
    },
  } = useModalItemView();

  const isXsmall = childrenSize === 'small';

  return (
    <DialogActions {...(ActionsProps as SpringDialogActionsProps)}>
      {cancelButtonText && (
        <Button
          data-sign="DialogCancelButton"
          fullWidth={isXsmall}
          disabled={loading}
          {...(cancelButtonProps as SpringButtonProps)}
          color="secondary"
          variant="outlined"
          onClick={(e) => onCancel?.(e, 'cancelClick')}
        >
          {cancelButtonText}
        </Button>
      )}
      {confirmButtonText && (
        <Button
          data-sign="DialogConfirmButton"
          fullWidth={isXsmall}
          disabled={loading}
          loading={loading}
          {...(confirmButtonProps as SpringButtonProps)}
          onClick={onConfirm}
        >
          {confirmButtonText}
        </Button>
      )}
    </DialogActions>
  );
};
