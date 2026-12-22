import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { LanguageProvider, useLanguage } from '@/contexts/LanguageContext';
import ReportsPortalPage from './ReportsPortalPage';

const mocks = vi.hoisted(() => ({
  warmUp: vi.fn(),
  perm: { loading: false, effectiveRoleKey: 'supervisor', isClient: false },
  fetchFilteredProjects: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u1', email: 'x@x.com' } }, error: null }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () =>
            Promise.resolve({
              data: [{ id: 't1', turbine_name: 'WTG-01', status: 'Aprobado', inspection_date: '2026-03-01' }],
              error: null,
            }),
        }),
      }),
    }),
  },
}));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.perm }));
vi.mock('@/utils/projectFiltering', () => ({ fetchFilteredProjects: (...a) => mocks.fetchFilteredProjects(...a) }));
vi.mock('@/services/libreTranslationService', () => ({ warmUpTranslationService: mocks.warmUp }));
vi.mock('@/components/ui/use-toast', () => ({ toast: vi.fn() }));
vi.mock('react-helmet', () => ({ Helmet: () => null }));

let changeLang;
const LangProbe = () => {
  changeLang = useLanguage().changeLanguage;
  return null;
};

const renderPortal = async (lang) => {
  localStorage.setItem('language', lang);
  await i18n.changeLanguage(lang);
  render(
    <LanguageProvider>
      <LangProbe />
      <ReportsPortalPage />
    </LanguageProvider>,
  );
  fireEvent.click(await screen.findByText('Parque Prueba'));
  return screen.findByRole('button', { name: /descargar reporte|download report/i });
};

const iframeLang = () => new URL(document.querySelector('iframe').src).searchParams.get('lang');

describe('Portal de Reportes: idioma de descarga', () => {
  beforeEach(() => {
    mocks.warmUp.mockClear();
    mocks.perm = { loading: false, effectiveRoleKey: 'supervisor', isClient: false };
    mocks.fetchFilteredProjects
      .mockReset()
      .mockResolvedValue([{ id: 'p1', name: 'Parque Prueba', client: 'Cliente', wind_farm: 'PE', project_type: 'DRONE' }]);
    window.matchMedia = () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    });
  });

  it('descarga en inglés cuando el idioma activo es inglés y calienta el Space', async () => {
    const btn = await renderPortal('en');
    fireEvent.click(btn);
    expect(iframeLang()).toBe('en');
    expect(mocks.warmUp).toHaveBeenCalled();
    expect(screen.getByText(/Generating report in English/i)).toBeTruthy();
  });

  it('descarga en español y no calienta el Space', async () => {
    const btn = await renderPortal('es');
    fireEvent.click(btn);
    expect(iframeLang()).toBe('es');
    expect(mocks.warmUp).not.toHaveBeenCalled();
  });

  it('el cliente no ve el estado interno del proyecto en las tarjetas', async () => {
    mocks.perm = { loading: false, effectiveRoleKey: 'client', isClient: true };
    localStorage.setItem('language', 'es');
    await i18n.changeLanguage('es');
    render(
      <LanguageProvider>
        <ReportsPortalPage />
      </LanguageProvider>,
    );
    await screen.findByText('Parque Prueba');
    expect(screen.queryByText('Planeación')).toBeNull();
    // El cliente lee sus inspecciones por la vista permitida
    expect(mocks.fetchFilteredProjects).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }), { client: true });
  });

  it('el personal (planner_palas) sí ve el estado del proyecto', async () => {
    mocks.perm = { loading: false, effectiveRoleKey: 'planner_palas', isClient: false };
    localStorage.setItem('language', 'es');
    await i18n.changeLanguage('es');
    render(
      <LanguageProvider>
        <ReportsPortalPage />
      </LanguageProvider>,
    );
    await screen.findByText('Parque Prueba');
    expect(screen.getByText('Planeación')).toBeInTheDocument();
    expect(mocks.fetchFilteredProjects).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }), { client: false });
  });

  it('al cambiar el idioma, la siguiente descarga usa el nuevo idioma', async () => {
    await renderPortal('es');
    await act(async () => changeLang('en'));
    fireEvent.click(await screen.findByRole('button', { name: /descargar reporte|download report/i }));
    expect(iframeLang()).toBe('en');
    expect(i18n.language.startsWith('en')).toBe(true);
  });
});
