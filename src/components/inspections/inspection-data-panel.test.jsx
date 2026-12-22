import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@/i18n/i18n';
import InspectionDataPanel, { InspectionDataButton } from './InspectionDataPanel';

const mocks = vi.hoisted(() => ({ getInspectionTurbines: vi.fn() }));
vi.mock('@/data/repositories/inspectionProjectsRepository', () => ({ getInspectionTurbines: mocks.getInspectionTurbines }));
vi.mock('@/lib/storageUrls', () => ({ signImageUrl: vi.fn() }));
vi.mock('@/hooks/useProjectMapData', () => ({ useProjectMapData: () => ({ rows: [], loading: false, error: null, reload: vi.fn() }) }));
vi.mock('@/components/maps/TurbineMapSection', () => ({
  default: ({ items, onOpenReport }) => (
    <div data-testid="turbine-map">
      {items.map((item) => (
        <button key={item.id} type="button" disabled={!item.canOpenReport} onClick={() => onOpenReport(item)}>
          {`Abrir ${item.name} (${item.statusLabel})`}
        </button>
      ))}
    </div>
  ),
}));

let open;
beforeEach(() => {
  open = vi.spyOn(window, 'open').mockImplementation(() => null);
  mocks.getInspectionTurbines.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe('InspectionDataPanel', () => {
  it('LPS: una turbina con mediciones está hecha y abre el visor LPS en una pestaña nueva', async () => {
    mocks.getInspectionTurbines.mockResolvedValue({
      turbines: [
        { id: 't1', turbine_name: 'WTG-01', status: 'Pendiente', lps_data: { resistencia_ohm: 2.3 }, coordinates: { lat: 19, lng: -99 } },
        { id: 't2', turbine_name: 'WTG-02', status: 'Pendiente', lps_data: {} },
      ],
      progressRows: [],
    });
    render(<InspectionDataPanel project={{ id: 'l1', type: 'LPS' }} />);
    const map = await screen.findByTestId('turbine-map');
    expect(within(map).getByRole('button', { name: 'Abrir WTG-02 (Pendiente)' })).toBeDisabled();
    fireEvent.click(within(map).getByRole('button', { name: 'Abrir WTG-01 (Completado)' }));
    expect(open).toHaveBeenCalledWith('/lps-viewer/l1/WTG-01', '_blank', 'noopener,noreferrer');
    expect(mocks.getInspectionTurbines).toHaveBeenCalledWith({ id: 'l1', type: 'LPS' }, { approvedOnly: false });
  });

  it('Dron: abre el visor de reportes', async () => {
    mocks.getInspectionTurbines.mockResolvedValue({
      turbines: [{ id: 't1', turbine_name: 'A 01', status: 'Aprobado', coordinates: null }],
      progressRows: [],
    });
    render(<InspectionDataPanel project={{ id: 'd1', type: 'Dron' }} approvedOnly />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir A 01 (Completado)' }));
    expect(open).toHaveBeenCalledWith('/report-viewer/d1/A%2001', '_blank', 'noopener,noreferrer');
    expect(mocks.getInspectionTurbines).toHaveBeenCalledWith({ id: 'd1', type: 'Dron' }, { approvedOnly: true });
  });

  it('sin turbinas → «Sin turbinas registradas.»', async () => {
    mocks.getInspectionTurbines.mockResolvedValue({ turbines: [], progressRows: [] });
    render(<InspectionDataPanel project={{ id: 'l1', type: 'LPS' }} />);
    expect(await screen.findByText('Sin turbinas registradas.')).toBeInTheDocument();
  });
});

describe('InspectionDataButton', () => {
  it('«Ver datos» abre un diálogo con el panel del proyecto', async () => {
    mocks.getInspectionTurbines.mockResolvedValue({ turbines: [{ id: 't1', turbine_name: 'WTG-01', status: 'Aprobado' }], progressRows: [] });
    render(<InspectionDataButton project={{ id: 'l1', type: 'LPS', name: 'LPS Norte' }} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Ver datos/ }));
    const dialog = await screen.findByRole('dialog', { name: /LPS Norte/ });
    expect(await within(dialog).findByTestId('turbine-map')).toBeInTheDocument();
    expect(mocks.getInspectionTurbines).toHaveBeenCalledWith({ id: 'l1', type: 'LPS' }, { approvedOnly: false });
  });
});
