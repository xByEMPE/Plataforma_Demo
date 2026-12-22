import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PackageSearch, Download } from 'lucide-react';
import { tx } from '@/i18n/tx';
import { supabase } from '@/lib/supabase';
import {
  DETAIL_COLUMNS,
  TOTAL_COLUMNS,
  exportWorkbook,
  fetchConsumptions,
  formatIsoDate,
  totalsByMaterial,
} from '@/lib/materialConsumption';
import PageHeader from '@/components/layout/PageHeader';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import Reveal from '@/components/ui/Reveal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

// Campo del formulario -> clave del filtro de fetchConsumptions.
const FILTER_FIELDS = [
  { key: 'from', label: 'Fecha desde', type: 'date' }, // filtra recorded_on
  { key: 'to', label: 'Fecha hasta', type: 'date' },
  { key: 'windFarm', label: 'Parque', type: 'text' },
  { key: 'turbine', label: 'Turbina', type: 'text' },
  { key: 'repairer', label: 'Reparador', type: 'text' },
  { key: 'materialCode', label: 'Clave de material', type: 'text' },
  { key: 'bladeCategory', label: 'Categoría de pala', type: 'text' },
];

const EMPTY_FORM = Object.fromEntries(FILTER_FIELDS.map((f) => [f.key, '']));

const TH = 'whitespace-nowrap border-b border-line-subtle px-3 py-2 text-left text-xs font-bold uppercase tracking-wider text-ink-muted';
const TD = 'border-b border-line-subtle px-3 py-2 text-sm';
const NUM = 'text-right tabular-nums';

// Solo viajan al servidor los filtros con valor.
const compact = (form) =>
  Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, v.trim()]));

const DataTable = ({ columns, numericColumns, rows, caption }) => (
  <div className="overflow-x-auto">
    <table className="w-full border-collapse">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {columns.map((c, i) => (
            <th key={c} scope="col" className={`${TH} ${numericColumns.includes(i) ? 'text-right' : ''}`}>
              {tx(c)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, r) => (
          <tr key={r}>
            {cells.map((cell, i) => (
              <td key={i} className={`${TD} ${numericColumns.includes(i) ? NUM : ''}`}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/**
 * Centro de Operaciones › Consumo de materiales: totales por material y detalle por reparación, con exportación a
 * Excel. Lee la vista repair_material_consumption_v (ver docs/superpowers/specs/2026-12-15-consumo-materiales-palas-design.md).
 * El acceso lo decide la ruta (RegistryGuard con el permiso `proyectos`).
 */
const MaterialConsumptionPage = () => {
  useTranslation(); // re-renderiza al cambiar de idioma (tx lee el idioma activo)
  const [form, setForm] = useState(EMPTY_FORM);
  const [applied, setApplied] = useState({});
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [tab, setTab] = useState('totales');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);

  const load = useCallback(async (filters) => {
    setStatus('loading');
    setExportError(false);
    try {
      setRows(await fetchConsumptions(supabase, filters));
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load(applied);
  }, [applied, load]);

  const totals = useMemo(() => totalsByMaterial(rows), [rows]);
  const isEmpty = status === 'ready' && rows.length === 0;

  const onSubmit = (e) => {
    e.preventDefault();
    const next = compact(form);
    // Mismos filtros: el efecto no se dispara, así que se recarga a mano.
    if (JSON.stringify(next) === JSON.stringify(applied)) load(next);
    else setApplied(next);
  };

  const onExport = async () => {
    setExporting(true);
    setExportError(false);
    try {
      await exportWorkbook({ kind: tab === 'detalle' ? 'detalle' : 'totales', rows });
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  const totalRows = totals.map((t) => [t.materialCode, t.materialName, t.unit, t.total, t.repairs]);
  const detailRows = rows.map((r) => [
    formatIsoDate(r.recorded_on), r.iso_week, r.iso_year, r.repairer, r.wind_farm, r.turbine, r.damage_type, r.report_no,
    r.material_code, r.quantity, r.unit, r.material_name, r.comment, r.lot_serial, r.project_code, r.team_name,
  ]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 text-ink sm:p-8">
      <Reveal>
        <PageHeader
          icon={<PackageSearch size={24} />}
          overline={tx('Centro de Operaciones')}
          title={tx('Consumo de materiales')}
          description={tx('Materiales consumidos en la reparación de palas, por material y por reparación.')}
        />
      </Reveal>
      <Reveal>
        <BentoCard flat>
          <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
            {FILTER_FIELDS.map(({ key, label, type }) => (
              <div key={key} className="flex min-w-[9rem] flex-1 flex-col gap-1">
                <label htmlFor={`consumo-${key}`} className="text-xs font-bold text-ink-muted">
                  {tx(label)}
                </label>
                <Input
                  id={`consumo-${key}`}
                  type={type}
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              </div>
            ))}
            <Button type="submit" disabled={status === 'loading'}>
              {tx('Aplicar')}
            </Button>
          </form>
        </BentoCard>
      </Reveal>
      <Reveal>
        <BentoCard flat>
          <Tabs value={tab} onValueChange={(v) => { setTab(v); setExportError(false); }}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <TabsList>
                <TabsTrigger value="totales">{tx('Totales')}</TabsTrigger>
                <TabsTrigger value="detalle">{tx('Detalle')}</TabsTrigger>
              </TabsList>
              <Button
                type="button"
                variant="outline"
                onClick={onExport}
                disabled={status !== 'ready' || isEmpty || exporting}
              >
                <Download size={16} aria-hidden="true" className="mr-2" />
                {tx('Exportar a Excel')}
              </Button>
            </div>
            {exportError && (
              <p role="alert" className="mb-3 text-sm text-danger">
                {tx('No se pudo exportar el archivo')}
              </p>
            )}
            {status === 'loading' && (
              <p role="status" className="py-12 text-center text-sm text-ink-muted">{tx('Cargando...')}</p>
            )}
            {status === 'error' && (
              <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center">
                <p className="text-sm">{tx('No se pudo cargar el consumo')}</p>
                <Button type="button" variant="outline" onClick={() => load(applied)}>
                  {tx('Reintentar')}
                </Button>
              </div>
            )}
            {isEmpty && (
              <EmptyState icon={PackageSearch}>
                {Object.keys(applied).length > 0 ? tx('Sin consumos con estos filtros') : tx('Sin consumos en este rango')}
              </EmptyState>
            )}
            {status === 'ready' && !isEmpty && (
              <>
                <TabsContent value="totales">
                  <DataTable
                    caption={tx('Totales')}
                    columns={TOTAL_COLUMNS}
                    numericColumns={[3, 4]}
                    rows={totalRows}
                  />
                </TabsContent>
                <TabsContent value="detalle">
                  <DataTable
                    caption={tx('Detalle')}
                    columns={DETAIL_COLUMNS}
                    numericColumns={[1, 2, 9]}
                    rows={detailRows}
                  />
                </TabsContent>
              </>
            )}
          </Tabs>
        </BentoCard>
      </Reveal>
    </div>
  );
};

export default MaterialConsumptionPage;
