"""Importador del Excel del almacén: catálogo de materiales + histórico de consumos.

Lee el libro (hojas CATALOGO y CONSUMO_REPARACION) y genera:
  * un SQL idempotente (--sql-out) para aplicar en una base local o, con aprobación, en producción;
  * el JSON del catálogo para el servidor ficticio de la app (--app-json-out).

El Excel se trata como dato no confiable: todo valor pasa por `sql_literal` antes de llegar al SQL.
El JSON de la app es solo para el servidor ficticio de la app: los ids pueden no coincidir con la base
para los materiales enlazados por nombre a filas ya existentes (la base conserva su id original).
Uso: python -I tools/materials/import_almacen.py <excel> --sql-out <ruta> --app-json-out <ruta>
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
import uuid
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from zoneinfo import ZoneInfo

import openpyxl

NAMESPACE = uuid.UUID("6f1b6a52-3c1e-4d0b-9a57-2f0e8b7c41aa")
TZ = ZoneInfo("America/Mexico_City")
MAX_DECIMALS = 4
MAX_QUANTITY = Decimal(10) ** 8
CODE_RE = re.compile(r"^MAT-\d+$", re.ASCII)
LOT_RE = re.compile(r"\b(?:lote|serie)\s*:\s*([^\s(]+)", re.IGNORECASE)

UNIT_ALIASES = {
    "pza": "pza", "pzas": "pza", "pz": "pza", "pieza": "pza", "piezas": "pza",
    "m": "m", "mt": "m", "mts": "m", "metro": "m", "metros": "m",
    "kg": "kg", "kgs": "kg", "kilo": "kg", "kilos": "kg", "kilogramo": "kg", "kilogramos": "kg",
    "lts": "lts", "lt": "lts", "l": "lts", "litro": "lts", "litros": "lts",
    "galones": "galones", "galon": "galones", "gal": "galones",
    "rollos": "rollos", "rollo": "rollos",
    "caja": "caja", "cajas": "caja",
}


@dataclass(frozen=True)
class Material:
    code: str
    name: str
    unit: str | None
    category: str | None
    presentation: str | None
    row: int

    @property
    def id(self) -> uuid.UUID:
        return material_id(self.code)


@dataclass(frozen=True)
class Consumption:
    registro: str
    ordinal: int
    code: str
    quantity: Decimal
    unit: str
    lot_serial: str | None
    comment: str | None
    repairer: str | None
    park: str | None
    turbine: str | None
    damage_type: str | None
    report_no: str | None
    started_on: date | None
    finished_on: date | None
    recorded_at: datetime
    row: int

    @property
    def id(self) -> uuid.UUID:
        return consumption_id(self.registro, self.code, self.ordinal)


@dataclass(frozen=True)
class Rejected:
    row: int
    reason: str
    imported: bool = False  # True: aviso sobre una fila que sí se importó


# ----------------------------------------------------------------------------- valores

def _fold(text: object) -> str:
    """Minúsculas, sin acentos ni signos: para comparar encabezados y unidades."""
    decomposed = unicodedata.normalize("NFKD", str(text))
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]", "", stripped.lower())


def normalize_unit(raw: str | None) -> str | None:
    if raw is None:
        return None
    return UNIT_ALIASES.get(_fold(raw))


def parse_quantity(raw: object) -> Decimal | None:
    if raw is None or isinstance(raw, bool):
        return None
    try:
        if isinstance(raw, float):
            value = Decimal(repr(round(raw, 10)))
        elif isinstance(raw, (int, Decimal)):
            value = Decimal(raw)
        else:
            text = str(raw).strip().replace(",", ".")
            if not text:
                return None
            value = Decimal(text)
    except (InvalidOperation, ValueError):
        return None
    if not value.is_finite() or value <= 0 or value >= MAX_QUANTITY:
        return None
    value = value.normalize()
    exponent = value.as_tuple().exponent
    if isinstance(exponent, int) and exponent < -MAX_DECIMALS:
        return None
    return value


def extract_lot(comment: str | None) -> str | None:
    if not comment:
        return None
    match = LOT_RE.search(str(comment))
    if not match:
        return None
    return match.group(1).rstrip(".,;:") or None


def parse_date(raw: object) -> date | None:
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    if raw is None:
        return None
    text = str(raw).strip()
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def material_id(code: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, f"material|{code}")


def consumption_id(registro: str, code: str, ordinal: int) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, f"excel_almacen|{registro}|{code}|{ordinal}")


def _text(raw: object) -> str | None:
    if raw is None:
        return None
    if isinstance(raw, float) and raw.is_integer():
        return str(int(raw))
    text = str(raw).strip()
    return text or None


# ----------------------------------------------------------------------------- lectura

def _sheet_rows(wb, name: str):
    """Devuelve (índice de columnas por encabezado, filas con su número) de la hoja."""
    ws = wb[name]
    rows = list(enumerate(ws.iter_rows(values_only=True), start=1))
    for pos, (_, cells) in enumerate(rows):
        folded = [_fold(c) if c is not None else "" for c in cells]
        if "id" in folded:
            index = {h: i for i, h in enumerate(folded) if h and h not in ("",)}
            return index, rows[pos + 1:]
    raise ValueError(f"No se encontró la fila de encabezados (celda ID) en la hoja {name}")


def _cell(cells, index, header: str):
    i = index.get(header)
    if i is None or i >= len(cells):
        return None
    return cells[i]


def read_catalog(wb) -> list[Material]:
    return read_catalog_checked(wb)[0]


def read_catalog_checked(wb) -> tuple[list[Material], list[Rejected]]:
    """Catálogo y filas con clave MAT que se omitieron (duplicada o sin descripción)."""
    index, rows = _sheet_rows(wb, "CATALOGO")
    materials: dict[str, Material] = {}
    skipped: list[Rejected] = []
    for number, cells in rows:
        code = (_text(_cell(cells, index, "id")) or "").upper()
        if not CODE_RE.match(code):
            continue
        if code in materials:
            skipped.append(Rejected(number, "clave MAT duplicada en el catálogo"))
            continue
        name = _text(_cell(cells, index, "descripcion"))
        if not name:
            skipped.append(Rejected(number, "descripción vacía en el catálogo"))
            continue
        materials[code] = Material(
            code=code,
            name=name,
            unit=normalize_unit(_text(_cell(cells, index, "unidad"))),
            category=_text(_cell(cells, index, "categoria")),
            presentation=_text(_cell(cells, index, "presentacioncomercial")),
            row=number,
        )
    return list(materials.values()), skipped


def read_consumptions(wb, catalog: list[Material]) -> tuple[list[Consumption], list[Rejected]]:
    by_code = {m.code: m for m in catalog}
    index, rows = _sheet_rows(wb, "CONSUMO_REPARACION")
    consumptions: list[Consumption] = []
    rejected: list[Rejected] = []
    seen: dict[tuple[str, str], int] = {}
    for number, cells in rows:
        if all(c is None or str(c).strip() == "" for c in cells):
            continue
        registro = _text(_cell(cells, index, "nregistro"))
        code = (_text(_cell(cells, index, "id")) or "").upper()
        material = by_code.get(code)
        if material is None:
            rejected.append(Rejected(number, "clave MAT desconocida"))
            continue
        started = parse_date(_cell(cells, index, "fechainicio"))
        finished = parse_date(_cell(cells, index, "fechatermino"))
        park = _text(_cell(cells, index, "parqueeolico"))
        turbine = _text(_cell(cells, index, "turbina"))
        damage_type = _text(_cell(cells, index, "tipodedano"))
        report_no = _text(_cell(cells, index, "ninforme"))
        if not registro:
            # El Excel real trae vacía la columna N° Registro: la reparación se identifica por su
            # clave natural (informe, fechas, parque, turbina y tipo de daño). Estable entre cargas.
            parts = [report_no, started, finished, park, turbine, damage_type]
            if not any(parts[0:1] + parts[3:5]):
                rejected.append(Rejected(number, "registro vacío"))
                continue
            registro = "auto|" + "|".join("" if p is None else str(p) for p in parts)
        # El ordinal cuenta todas las filas del par (registro, MAT), también las rechazadas,
        # para que corregir una fila no cambie los ids de las demás.
        ordinal = seen.get((registro, code), 0) + 1
        seen[(registro, code)] = ordinal
        quantity = parse_quantity(_cell(cells, index, "consumoreparacion"))
        if quantity is None:
            rejected.append(Rejected(number, "cantidad inválida"))
            continue
        if material.unit is None:
            rejected.append(Rejected(number, "unidad del catálogo inválida"))
            continue
        raw_finish = _cell(cells, index, "fechatermino")
        if finished is None and started is not None and _text(raw_finish) is not None:
            rejected.append(Rejected(
                number, "fecha de término inválida; se usó la de inicio", imported=True))
        day = finished or started
        if day is None:
            rejected.append(Rejected(number, "fecha inválida"))
            continue
        own_unit_raw = _text(_cell(cells, index, "unidad"))
        if own_unit_raw is not None and normalize_unit(own_unit_raw) != material.unit:
            # Se importa con la unidad del catálogo; el aviso permite revisar la cantidad a mano.
            rejected.append(Rejected(
                number,
                f"unidad de la fila ({own_unit_raw}) distinta de la del catálogo ({material.unit}); "
                "se usó la del catálogo",
                imported=True))
        comment = _text(_cell(cells, index, "comentarios"))
        consumptions.append(Consumption(
            registro=registro,
            ordinal=ordinal,
            code=code,
            quantity=quantity,
            unit=material.unit,
            lot_serial=extract_lot(comment),
            comment=comment,
            repairer=_text(_cell(cells, index, "reparador")),
            park=park,
            turbine=turbine,
            damage_type=damage_type,
            report_no=report_no,
            started_on=started,
            finished_on=finished,
            recorded_at=datetime(day.year, day.month, day.day, 12, 0, tzinfo=TZ),
            row=number,
        ))
    return consumptions, rejected


# ----------------------------------------------------------------------------- salidas

def sql_literal(value: object) -> str:
    """Literal SQL escapado; todo texto del Excel pasa por aquí."""
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, datetime):
        return "'" + value.isoformat() + "'::timestamptz"
    if isinstance(value, date):
        return "'" + value.isoformat() + "'::date"
    if isinstance(value, uuid.UUID):
        return "'" + str(value) + "'::uuid"
    text = str(value).replace("\x00", "").replace("'", "''")
    return "'" + text + "'"


def render_sql(materials: list[Material], consumptions: list[Consumption]) -> str:
    lit = sql_literal
    out = [
        "-- Generado por tools/materials/import_almacen.py. Contiene datos del Excel: NO se versiona.",
        "-- Idempotente: se puede aplicar varias veces con el mismo resultado.",
        "BEGIN;",
        "SET LOCAL standard_conforming_strings = on;",
        "SET LOCAL search_path = public;",
        "",
        "-- Catálogo: 1) enlaza materiales existentes por nombre (solo los que aún no tienen clave),",
        "-- 2) crea los que faltan, 3) refresca unidad/presentación/categoría por clave.",
    ]
    for m in materials:
        out.append(
            f"UPDATE public.materials SET code = {lit(m.code)}, unit = {lit(m.unit)}, "
            f"commercial_presentation = {lit(m.presentation)}, blade_category = {lit(m.category)}, active = true "
            f"WHERE code IS NULL AND upper(name) = upper({lit(m.name)}) "
            f"AND NOT EXISTS (SELECT 1 FROM public.materials WHERE code = {lit(m.code)}) "
            f"AND id = (SELECT id FROM public.materials WHERE code IS NULL "
            f"AND upper(name) = upper({lit(m.name)}) ORDER BY created_at, id LIMIT 1);"
        )
        out.append(
            "INSERT INTO public.materials (id, category, name, code, unit, commercial_presentation, blade_category, active) "
            f"SELECT {lit(m.id)}, 'consumable', {lit(m.name)}, {lit(m.code)}, {lit(m.unit)}, "
            f"{lit(m.presentation)}, {lit(m.category)}, true "
            f"WHERE NOT EXISTS (SELECT 1 FROM public.materials WHERE code = {lit(m.code)}) "
            "ON CONFLICT (id) DO NOTHING;"
        )
        out.append(
            f"UPDATE public.materials SET unit = {lit(m.unit)}, commercial_presentation = {lit(m.presentation)}, "
            f"blade_category = {lit(m.category)} WHERE code = {lit(m.code)};"
        )
    out += ["", "-- Histórico de consumos (source = excel_almacen): upsert por id determinista."]
    columns = (
        "id, source, damage_id, project_id, turbine_id, material_id, quantity, unit, lot_serial, comment, "
        "recorded_by, recorded_by_name, recorded_at, legacy_park, legacy_turbine, legacy_damage_type, "
        "legacy_report_no, legacy_started_on, legacy_finished_on"
    )
    updatable = [
        "material_id", "quantity", "unit", "lot_serial", "comment", "recorded_by_name", "recorded_at",
        "legacy_park", "legacy_turbine", "legacy_damage_type", "legacy_report_no",
        "legacy_started_on", "legacy_finished_on",
    ]
    set_clause = ", ".join(f"{c} = EXCLUDED.{c}" for c in updatable)
    old = ", ".join(f"c.{c}" for c in updatable)
    new = ", ".join(f"EXCLUDED.{c}" for c in updatable)
    for c in consumptions:
        out.append(
            f"INSERT INTO public.repair_material_consumptions AS c ({columns}) VALUES ("
            f"{lit(c.id)}, 'excel_almacen', NULL, NULL, NULL, "
            f"(SELECT id FROM public.materials WHERE code = {lit(c.code)}), "
            f"{lit(c.quantity)}, {lit(c.unit)}, {lit(c.lot_serial)}, {lit(c.comment)}, NULL, {lit(c.repairer)}, "
            f"{lit(c.recorded_at)}, {lit(c.park)}, {lit(c.turbine)}, {lit(c.damage_type)}, {lit(c.report_no)}, "
            f"{lit(c.started_on)}, {lit(c.finished_on)}) "
            f"ON CONFLICT (id) DO UPDATE SET {set_clause} "
            f"WHERE ({old}) IS DISTINCT FROM ({new});"
        )
    out += ["", "COMMIT;", ""]
    return "\n".join(out)


def app_json(materials: list[Material]) -> list[dict]:
    # El parser del servidor ficticio exige unidad no nula: un solo material sin unidad rompería todo el catálogo.
    return [
        {
            "id": str(m.id), "code": m.code, "name": m.name, "unit": m.unit,
            "bladeCategory": m.category, "active": True,
        }
        for m in materials
        if m.code and m.unit is not None
    ]


# ----------------------------------------------------------------------------- CLI

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("excel", type=Path)
    parser.add_argument("--sql-out", type=Path, required=True)
    parser.add_argument(
        "--app-json-out", type=Path, required=True,
        help="solo para el servidor ficticio de la app; los ids pueden no coincidir con la base "
             "para materiales enlazados por nombre")
    args = parser.parse_args(argv)

    wb = openpyxl.load_workbook(args.excel, data_only=True, read_only=True)
    try:
        catalog, skipped = read_catalog_checked(wb)
        consumptions, rejected = read_consumptions(wb, catalog)
        rejected = skipped + rejected
    finally:
        wb.close()

    args.sql_out.parent.mkdir(parents=True, exist_ok=True)
    args.sql_out.write_text(render_sql(catalog, consumptions), encoding="utf-8")
    args.app_json_out.parent.mkdir(parents=True, exist_ok=True)
    args.app_json_out.write_text(
        json.dumps(app_json(catalog), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    dropped = [r for r in rejected if not r.imported]
    print(f"materiales: {len(catalog)}, consumos: {len(consumptions)}, rechazados: {len(dropped)}")
    for r in rejected:
        print(f"  fila {r.row}: {r.reason}" + (" (fila importada)" if r.imported else ""))
    print("aviso: el JSON de la app es solo para el servidor ficticio; sus ids pueden no coincidir con la "
          "base para materiales enlazados por nombre a filas existentes (no se sabe sin conectar a la base).")
    no_unit = [m.code for m in catalog if m.unit is None]
    if no_unit:
        print(f"materiales sin unidad reconocida: {', '.join(no_unit)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
