import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/i18n/i18n';
import { LocationStep } from './ProjectWizardSteps';

const PARKS = [
  { id: 'pk1', name: 'Parque Uno', turbineCount: 5 },
  { id: 'pk2', name: 'Parque Dos', turbineCount: 8 },
];
const latest = { draft: null };
const Harness = () => {
  const [draft, setDraft] = useState({
    parkId: 'pk1',
    turbineIds: ['w1', 'w2', 'w3'],
    teams: [{ key: 't-1', name: 'Equipo 1', turbineIds: ['w1'] }, { key: 't-2', name: 'Equipo 2', turbineIds: ['w2', 'w3'] }],
  });
  latest.draft = draft;
  const set = (patch) => setDraft((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  return <LocationStep draft={draft} set={set} parks={PARKS} park={PARKS.find((p) => p.id === draft.parkId)} />;
};

const choosePark = (id) => {
  fireEvent.focus(screen.getByLabelText('Parque'));
  fireEvent.click(document.querySelector(`[role=option][data-value="${id}"]`));
};

describe('paso 2: cambio de parque', () => {
  it('elegir otro parque vacía los aerogeneradores del proyecto y los de todos los equipos', () => {
    render(<Harness />);
    choosePark('pk2');
    expect(latest.draft.parkId).toBe('pk2');
    expect(latest.draft.turbineIds).toEqual([]);
    expect(latest.draft.teams.map((t) => t.turbineIds)).toEqual([[], []]);
  });

  it('volver a elegir el mismo parque no los vacía', () => {
    render(<Harness />);
    choosePark('pk1');
    expect(latest.draft.turbineIds).toEqual(['w1', 'w2', 'w3']);
    expect(latest.draft.teams.map((t) => t.turbineIds)).toEqual([['w1'], ['w2', 'w3']]);
  });
});
