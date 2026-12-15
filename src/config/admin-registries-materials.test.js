import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import RegistryCards from '@/components/admin/RegistryCards';
import { ADMIN_REGISTRIES, MATERIAL_CATEGORIES, MATERIAL_UNITS } from './adminRegistries';

const materiales = ADMIN_REGISTRIES.find((r) => r.id === 'materiales');

describe('registro Materiales', () => {
  it('tiene las columnas de clave, unidad, presentación, categoría de pala y activo', () => {
    const keys = materiales.columns.map((c) => c.key);
    ['code', 'name', 'unit', 'commercial_presentation', 'blade_category', 'active'].forEach((k) => expect(keys).toContain(k));
  });

  it('lee las columnas nuevas ordenado por clave', () => {
    ['code', 'unit', 'commercial_presentation', 'blade_category', 'active'].forEach((c) => expect(materiales.source.select).toContain(c));
    expect(materiales.source.order).toBe('code');
  });

  it('agrega la categoría Tela y exporta las unidades', () => {
    expect(MATERIAL_CATEGORIES.fabric).toBe('Tela');
    expect(MATERIAL_UNITS).toEqual({ pza: 'Pieza', m: 'Metro', kg: 'Kilogramo', lts: 'Litro', galones: 'Galón', rollos: 'Rollo', caja: 'Caja' });
  });

  it('el campo unit del formulario es un select con las 7 unidades', () => {
    const field = materiales.form.fields.find((f) => f.key === 'unit');
    expect(field.input).toBe('select');
    const col = materiales.columns.find((c) => c.key === 'unit');
    expect(Object.keys(col.options)).toEqual(Object.keys(MATERIAL_UNITS));
  });

  it('muestra «Sin unidad» cuando la unidad es null', () => {
    const rows = [{ id: '1', name: 'Resina', code: 'MAT-1', unit: null, category: 'consumable' }];
    render(React.createElement(RegistryCards, { card: materiales.card, columns: materiales.columns, rows }));
    expect(screen.getByText('Sin unidad')).toBeInTheDocument();
  });
});
