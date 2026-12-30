import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/i18n/i18n';
import SearchableSelect from './SearchableSelect';

const OPTIONS = [
  { value: 's-rep', label: 'Reparación de palas' },
  { value: 's-lps', label: 'Inspección LPS' },
];

const setup = (props = {}) => {
  const onChange = vi.fn();
  render(<SearchableSelect id="f" value="" options={OPTIONS} onChange={onChange} placeholder="Elige" {...props} />);
  return { onChange, input: screen.getByRole('combobox') };
};

describe('SearchableSelect', () => {
  it('filtra por subcadena sin acentos ni mayúsculas', () => {
    const { input } = setup();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'reparacion de PALAS' } });
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Reparación de palas');
  });

  it('elegir con clic llama onChange con el value y muestra la etiqueta', () => {
    const { onChange, input } = setup();
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole('option', { name: 'Reparación de palas' }));
    expect(onChange).toHaveBeenCalledWith('s-rep');
  });

  it('con value muestra la etiqueta de la opción', () => {
    const { input } = setup({ value: 's-rep' });
    expect(input).toHaveValue('Reparación de palas');
  });

  it('teclado: flechas y Enter eligen; Escape cierra', () => {
    const { onChange, input } = setup();
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('s-lps');

    fireEvent.focus(input);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('con el teclado, la opción resaltada se desplaza a la vista', () => {
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      const { input } = setup();
      fireEvent.focus(input);
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(scroll).toHaveBeenLastCalledWith({ block: 'nearest' });
      expect(scroll.mock.contexts.at(-1)).toBe(screen.getByRole('option', { name: 'Inspección LPS' }));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('un mousedown en la lista (p. ej. en su barra de scroll) no quita el foco ni la cierra', () => {
    const { input } = setup();
    fireEvent.focus(input);
    const list = screen.getByRole('listbox');
    // fireEvent devuelve false cuando el manejador llamó a preventDefault: el navegador no movería el foco
    expect(fireEvent.mouseDown(list)).toBe(false);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('sin coincidencias lo dice', () => {
    const { input } = setup();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('Sin coincidencias')).toBeInTheDocument();
  });

  it('deshabilitado no abre la lista', () => {
    const { input } = setup({ disabled: true });
    expect(input).toBeDisabled();
    fireEvent.click(input);
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('al salir sin elegir vuelve a la etiqueta del value actual', () => {
    const { input } = setup({ value: 's-rep' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Insp' } });
    expect(input).toHaveValue('Insp');
    fireEvent.blur(input);
    expect(input).toHaveValue('Reparación de palas');
  });
});
