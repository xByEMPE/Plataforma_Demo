import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import DownloadButtons from './DownloadButtons';

const mocks = vi.hoisted(() => ({
  daily: { dailyPdf: vi.fn(), weeklyPdf: vi.fn(), loadAssets: vi.fn(), savePdf: vi.fn() },
  weekly: { weeklyPdf: vi.fn(), loadAssets: vi.fn(), savePdf: vi.fn() },
  sheets: { dailySheets: vi.fn(), weeklySheets: vi.fn() },
  excel: { writeExcel: vi.fn() },
}));
vi.mock('@/lib/reportExport/pdfDaily', () => ({
  dailyPdf: mocks.daily.dailyPdf, loadAssets: mocks.daily.loadAssets, savePdf: mocks.daily.savePdf,
}));
vi.mock('@/lib/reportExport/pdfWeekly', () => ({
  weeklyPdf: mocks.weekly.weeklyPdf, loadAssets: mocks.weekly.loadAssets, savePdf: mocks.weekly.savePdf,
}));
vi.mock('@/lib/reportExport/excelSheets', () => mocks.sheets);
vi.mock('@/lib/reportExport/writeExcel', () => mocks.excel);

const model = { fileBase: 'Reporte diario PE-162-26 2026-12-29 Cuadrilla A' };
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const pdfBtn = () => screen.getByRole('button', { name: /Descargar PDF|Generando/ });

beforeEach(() => {
  Object.values(mocks).forEach((group) => Object.values(group).forEach((fn) => fn.mockReset()));
  mocks.daily.loadAssets.mockResolvedValue({ logo: null });
  mocks.weekly.loadAssets.mockResolvedValue({ logo: null });
  mocks.daily.dailyPdf.mockReturnValue('doc-diario');
  mocks.weekly.weeklyPdf.mockReturnValue('doc-semanal');
  mocks.sheets.dailySheets.mockReturnValue([{ name: 'Diario', rows: [] }]);
  mocks.sheets.weeklySheets.mockReturnValue([{ name: 'Semanal', rows: [] }]);
  mocks.excel.writeExcel.mockResolvedValue(undefined);
});

describe('botones de descarga', () => {
  it('muestra «Descargar PDF» y «Descargar Excel» de al menos 44 px', () => {
    render(<DownloadButtons kind="daily" loadModel={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Descargar PDF' })).toHaveClass('min-h-11');
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toHaveClass('min-h-11');
  });

  it('PDF diario: un clic carga el modelo una vez, pide las fotos y guarda con el nombre de archivo', async () => {
    const loadModel = vi.fn().mockResolvedValue(model);
    render(<DownloadButtons kind="daily" loadModel={loadModel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Archivo descargado');
    expect(loadModel).toHaveBeenCalledTimes(1);
    expect(mocks.daily.loadAssets).toHaveBeenCalledWith(model, { photos: true });
    expect(mocks.daily.dailyPdf).toHaveBeenCalledWith(model, { logo: null });
    expect(mocks.daily.savePdf).toHaveBeenCalledWith('doc-diario', model.fileBase);
  });

  it('PDF semanal: no pide fotos', async () => {
    const weeklyModel = { fileBase: 'Reporte semanal PE-162-26 2026-12-21' };
    render(<DownloadButtons kind="weekly" loadModel={() => Promise.resolve(weeklyModel)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await screen.findByRole('status');
    expect(mocks.weekly.loadAssets).toHaveBeenCalledWith(weeklyModel, { photos: false });
    expect(mocks.weekly.weeklyPdf).toHaveBeenCalledWith(weeklyModel, { logo: null });
    expect(mocks.weekly.savePdf).toHaveBeenCalledWith('doc-semanal', weeklyModel.fileBase);
  });

  it('Excel diario y semanal: arma las hojas del modelo y las escribe con el nombre de archivo', async () => {
    const { unmount } = render(<DownloadButtons kind="daily" loadModel={() => Promise.resolve(model)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await screen.findByRole('status');
    expect(mocks.sheets.dailySheets).toHaveBeenCalledWith(model);
    expect(mocks.excel.writeExcel).toHaveBeenCalledWith([{ name: 'Diario', rows: [] }], model.fileBase);
    expect(mocks.daily.savePdf).not.toHaveBeenCalled();
    unmount();

    const weeklyModel = { fileBase: 'Reporte semanal PE-162-26 2026-12-21' };
    render(<DownloadButtons kind="weekly" loadModel={() => Promise.resolve(weeklyModel)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await screen.findByRole('status');
    expect(mocks.sheets.weeklySheets).toHaveBeenCalledWith(weeklyModel);
    expect(mocks.excel.writeExcel).toHaveBeenLastCalledWith([{ name: 'Semanal', rows: [] }], weeklyModel.fileBase);
  });

  it('mientras genera deshabilita ambos botones, el pulsado dice «Generando…» y un doble clic no duplica la descarga', async () => {
    const gate = deferred();
    const loadModel = vi.fn(() => gate.promise);
    render(<DownloadButtons kind="daily" loadModel={loadModel} />);
    const pdf = pdfBtn();
    fireEvent.click(pdf);
    fireEvent.click(pdf);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(loadModel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Generando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeDisabled();
    gate.resolve(model);
    await screen.findByRole('status');
    expect(mocks.daily.savePdf).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Descargar PDF' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled();
  });

  it('si loadModel falla, muestra la alerta con el error y vuelve a habilitar los botones', async () => {
    render(<DownloadButtons kind="daily" loadModel={() => Promise.reject(new Error('sin red'))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar el archivo: sin red');
    expect(screen.getByRole('button', { name: 'Descargar PDF' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('si el escritor falla sin mensaje, dice «error desconocido»', async () => {
    mocks.excel.writeExcel.mockRejectedValue(new Error(''));
    render(<DownloadButtons kind="daily" loadModel={() => Promise.resolve(model)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar el archivo: error desconocido');
  });

  it('si no hay modelo (nulo), dice que no encontró el reporte y no escribe nada', async () => {
    render(<DownloadButtons kind="weekly" loadModel={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos el reporte para descargar.');
    expect(mocks.excel.writeExcel).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled();
  });

  it('un nuevo intento limpia el mensaje anterior', async () => {
    const loadModel = vi.fn().mockRejectedValueOnce(new Error('falló')).mockResolvedValue(model);
    render(<DownloadButtons kind="daily" loadModel={loadModel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Archivo descargado');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('no actualiza el estado si se desmonta mientras genera', async () => {
    const gate = deferred();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<DownloadButtons kind="daily" loadModel={() => gate.promise} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    unmount();
    gate.resolve(model);
    await waitFor(() => expect(mocks.daily.savePdf).toHaveBeenCalled());
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
