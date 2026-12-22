import validator from '@rjsf/validator-ajv8';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Form } from '../../test/features/Form';

const schema = {
  type: 'object' as const,
  properties: { notes: { type: 'string' as const, title: 'Notes' } },
};

describe('TextareaWidget', () => {
  it('edits multiline text when no row count is configured', () => {
    const onChange = vi.fn();
    render(
      <Form
        schema={schema}
        validator={validator}
        uiSchema={{ notes: { 'ui:widget': 'textarea' } }}
        onChange={onChange}
      />,
    );

    const notes = screen.getByRole('textbox');
    expect(notes.tagName).toBe('TEXTAREA');
    fireEvent.change(notes, { target: { value: 'Follow up\nTomorrow' } });
    expect(notes).toHaveValue('Follow up\nTomorrow');
    expect(onChange.mock.calls.at(-1)?.[0].formData).toEqual({
      notes: 'Follow up\nTomorrow',
    });
  });

  it.each([4, '3'])('honors the configured textarea row count %s', (rows) => {
    render(
      <Form
        schema={schema}
        validator={validator}
        uiSchema={{
          notes: { 'ui:widget': 'textarea', 'ui:options': { rows } },
        }}
      />,
    );

    const notes = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(notes.tagName).toBe('TEXTAREA');
    expect(notes.rows).toBe(Number(rows));
  });
});
