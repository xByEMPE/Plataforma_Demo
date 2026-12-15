"""Pruebas del importador del Excel del almacén (libro sintético, sin datos reales)."""

import sys
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

import openpyxl
import pytest

sys.path.insert(0, str(Path(__file__).parent))

import import_almacen as ia

CAT_HEADERS = [
    "ID", "Categoría", "Descripción", "Unidad", "Presentación Comercial",
    "Stock Mínimo Recomendado", "Notas / Aplicación en Pala",
]
CON_HEADERS = [
    "N° Registro", "Fecha inicio", "Fecha termino", "Reparador", "Parque Eólico",
    "Turbina", "Tipo de Daño", "N° Informe", "ID", "Consumo Reparacion", "Unidad",
    "Descripcion", "Comentarios",
]


def make_workbook(tmp_path, consumos):
    wb = openpyxl.Workbook()
    cat = wb.active
    cat.title = "CATALOGO"
    cat.append(["CATÁLOGO DE MATERIALES"])
    cat.append([])
    cat.append(CAT_HEADERS)
    cat.append(["MAT-001", "Resinas", "Resina epóxica", "Kg", "bote 1 kg", 2, None])
    cat.append(["MAT-002", "Telas", "Fibra de vidrio", "m", "rollo", 1, "borde de ataque"])
    con = wb.create_sheet("CONSUMO_REPARACION")
    con.append(["CONSUMO"])
    con.append([])
    con.append(CON_HEADERS)
    for row in consumos:
        con.append(row)
    path = tmp_path / "x.xlsx"
    wb.save(path)
    return openpyxl.load_workbook(path, data_only=True, read_only=True)


def con_row(registro, code, qty, finish="15/03/2026", comment=None, unit=None):
    if unit is None:  # por defecto, la unidad del catálogo de make_workbook
        unit = "m" if code == "MAT-002" else "Kg"
    return [registro, "10/03/2026", finish, "Rep Uno", "Parque A", "T-01", "Grieta",
            "INF-1", code, qty, unit, "desc", comment]


def test_normalize_unit():
    assert ia.normalize_unit("Kg") == "kg"
    assert ia.normalize_unit(" KG ") == "kg"
    assert ia.normalize_unit("Galones") == "galones"
    assert ia.normalize_unit("pz") == "pza"
    assert ia.normalize_unit("pieza") == "pza"
    assert ia.normalize_unit("lt") == "lts"
    assert ia.normalize_unit("litros") == "lts"
    assert ia.normalize_unit("onzas") is None


def test_parse_quantity():
    assert ia.parse_quantity(0.4) == Decimal("0.4")
    assert ia.parse_quantity("0,0104") == Decimal("0.0104")
    assert ia.parse_quantity("") is None
    assert ia.parse_quantity(None) is None
    assert ia.parse_quantity(0) is None
    assert ia.parse_quantity(-1) is None
    assert ia.parse_quantity("1.23456") is None


def test_extract_lot():
    assert ia.extract_lot("LOTE:1000040123 (06/06/2027)") == "1000040123"
    assert ia.extract_lot("serie: AB-12") == "AB-12"
    assert ia.extract_lot("sin dato") is None


def test_ids_are_deterministic():
    assert ia.material_id("MAT-001") == ia.material_id("MAT-001")
    assert ia.material_id("MAT-001") != ia.material_id("MAT-002")
    assert ia.consumption_id("5", "MAT-002", 1) == ia.consumption_id("5", "MAT-002", 1)
    assert ia.consumption_id("5", "MAT-002", 1) != ia.consumption_id("5", "MAT-002", 2)


def test_read_consumptions_rejects_bad_rows(tmp_path):
    wb = make_workbook(tmp_path, [
        con_row("1", "MAT-001", 0.4, comment="LOTE:99 (01/01/2027)"),
        con_row("2", "MAT-999", 1),
        con_row("3", "MAT-001", None),
        con_row("4", "MAT-002", "2,5"),
    ])
    catalog = ia.read_catalog(wb)
    assert [m.code for m in catalog] == ["MAT-001", "MAT-002"]
    consumptions, rejected = ia.read_consumptions(wb, catalog)
    assert {(r.row, r.reason) for r in rejected} == {
        (5, "clave MAT desconocida"), (6, "cantidad inválida")}
    assert [c.unit for c in consumptions] == ["kg", "m"]
    assert consumptions[0].lot_serial == "99"
    assert consumptions[1].quantity == Decimal("2.5")


def test_ordinal_for_repeated_material(tmp_path):
    wb = make_workbook(tmp_path, [con_row("7", "MAT-001", 1), con_row("7", "MAT-001", 2)])
    consumptions, rejected = ia.read_consumptions(wb, ia.read_catalog(wb))
    assert not rejected
    assert [c.ordinal for c in consumptions] == [1, 2]
    assert consumptions[0].id != consumptions[1].id


def test_render_sql_is_idempotent_shape(tmp_path):
    wb = make_workbook(tmp_path, [con_row("1", "MAT-001", 1, comment="O'Brien")])
    catalog = ia.read_catalog(wb)
    consumptions, _ = ia.read_consumptions(wb, catalog)
    sql = ia.render_sql(catalog, consumptions)
    assert "ON CONFLICT (id) DO UPDATE" in sql
    assert "UPDATE public.materials SET code" in sql
    assert "WHERE code IS NULL AND upper(name) = upper(" in sql
    assert "'excel_almacen'" in sql
    assert "'consumable'" in sql
    assert "O''Brien" in sql
    statements = [ln for ln in sql.splitlines() if ln.strip() and not ln.startswith("--")]
    assert statements[0] == "BEGIN;"
    assert sql.rstrip().endswith("COMMIT;")


def test_dates_text_or_datetime(tmp_path):
    assert ia.parse_date("15/03/2026") == date(2026, 3, 15)
    assert ia.parse_date(datetime(2026, 3, 15)) == date(2026, 3, 15)
    assert ia.parse_date("basura") is None
    wb = make_workbook(tmp_path, [
        con_row("1", "MAT-001", 1, finish="15/03/2026"),
        con_row("2", "MAT-001", 1, finish=datetime(2026, 3, 15)),
    ])
    consumptions, _ = ia.read_consumptions(wb, ia.read_catalog(wb))
    for c in consumptions:
        assert c.finished_on == date(2026, 3, 15)
        assert c.recorded_at == datetime(2026, 3, 15, 12, 0, tzinfo=ZoneInfo("America/Mexico_City"))


def test_app_json_shape(tmp_path):
    wb = make_workbook(tmp_path, [])
    data = ia.app_json(ia.read_catalog(wb))
    assert data[0] == {
        "id": str(ia.material_id("MAT-001")), "code": "MAT-001", "name": "Resina epóxica",
        "unit": "kg", "bladeCategory": "Resinas", "active": True}


def test_app_json_skips_materials_without_unit_or_code():
    good = ia.Material("MAT-001", "A", "kg", None, None, 1)
    no_unit = ia.Material("MAT-002", "B", None, None, None, 2)
    no_code = ia.Material("", "C", "kg", None, None, 3)
    assert [d["code"] for d in ia.app_json([good, no_unit, no_code])] == ["MAT-001"]


def test_row_unit_disagreeing_with_catalog_is_warned_not_rejected(tmp_path):
    # MAT-002 es "m" en el catálogo; la fila trae "Kg"
    wb = make_workbook(tmp_path, [con_row("1", "MAT-002", 1, unit="Kg"), con_row("2", "MAT-001", 1)])
    consumptions, rejected = ia.read_consumptions(wb, ia.read_catalog(wb))
    assert len(consumptions) == 2
    assert consumptions[0].unit == "m"
    assert [(r.row, r.imported) for r in rejected] == [(4, True)]
    assert "unidad de la fila" in rejected[0].reason


@pytest.mark.parametrize("raw", ["", None, "abc", "-3"])
def test_parse_quantity_garbage(raw):
    assert ia.parse_quantity(raw) is None


def test_empty_registro_uses_natural_key(tmp_path):
    wb = make_workbook(tmp_path, [
        con_row(None, "MAT-001", 1), con_row(None, "MAT-001", 2), con_row(None, "MAT-002", 1)])
    consumptions, rejected = ia.read_consumptions(wb, ia.read_catalog(wb))
    assert not rejected
    assert [c.ordinal for c in consumptions] == [1, 2, 1]
    assert len({c.id for c in consumptions}) == 3
    again, _ = ia.read_consumptions(wb, ia.read_catalog(wb))
    assert [c.id for c in again] == [c.id for c in consumptions]


def test_sql_literal_escaping():
    assert ia.sql_literal("a'b") == "'a''b'"
    assert ia.sql_literal("a\\b") == "'a\\b'"
    assert ia.sql_literal("a\x00b") == "'ab'"
    attack = "x'); DROP TABLE public.materials; --"
    lit = ia.sql_literal(attack)
    assert lit == "'x''); DROP TABLE public.materials; --'"
    assert lit.count("'") % 2 == 0 and lit[1:-1].replace("''", "").count("'") == 0


def test_extract_lot_boundary_and_punctuation():
    assert ia.extract_lot("LOTE:123, otro") == "123"
    assert ia.extract_lot("lote:ABC.") == "ABC"
    assert ia.extract_lot("absolute: 5") is None


def test_render_twice_identical(tmp_path):
    wb = make_workbook(tmp_path, [con_row("1", "MAT-001", 1, comment="LOTE:9")])
    catalog = ia.read_catalog(wb)
    consumptions, _ = ia.read_consumptions(wb, catalog)
    assert ia.render_sql(catalog, consumptions) == ia.render_sql(catalog, consumptions)
    assert "SET LOCAL standard_conforming_strings = on;" in ia.render_sql(catalog, consumptions)


def test_catalog_skips_are_reported(tmp_path):
    # libro con clave duplicada y descripción vacía
    wb2 = openpyxl.Workbook()
    ws = wb2.active
    ws.title = "CATALOGO"
    ws.append(CAT_HEADERS)
    ws.append(["MAT-001", "R", "Uno", "kg", None, None, None])
    ws.append(["MAT-001", "R", "Otro", "kg", None, None, None])
    ws.append(["MAT-002", "R", None, "kg", None, None, None])
    path = tmp_path / "c.xlsx"
    wb2.save(path)
    ro = openpyxl.load_workbook(path, data_only=True, read_only=True)
    catalog, skipped = ia.read_catalog_checked(ro)
    assert [m.code for m in catalog] == ["MAT-001"]
    assert [(r.row, r.reason) for r in skipped] == [
        (3, "clave MAT duplicada en el catálogo"), (4, "descripción vacía en el catálogo")]


def test_bad_finish_date_falls_back_and_is_reported(tmp_path):
    wb = make_workbook(tmp_path, [con_row("1", "MAT-001", 1, finish="basura")])
    consumptions, rejected = ia.read_consumptions(wb, ia.read_catalog(wb))
    assert len(consumptions) == 1 and consumptions[0].recorded_at.day == 10
    assert [(r.row, r.reason, r.imported) for r in rejected] == [
        (4, "fecha de término inválida; se usó la de inicio", True)]
