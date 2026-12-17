-- Registros HSE (Task 3): catálogo inicial de los doce formatos (PT, JSA/AST y LOTO sin preguntas: solo fotos) y sus preguntas. Diseño: docs/superpowers/specs/2026-12-16-registros-hse-design.md (§2, §6.1).
-- Ids deterministas UUIDv5 con el namespace de la app (ReportIds.NAMESPACE de vind-campo-android), para que el teléfono los calcule igual:
--   plantilla: uuid_v5(ns, 'hse-template|' || code || '|' || version)
--   pregunta:  uuid_v5(ns, 'hse-item|' || code || '|' || version || '|' || item_code)   (item_code = <PREFIJO>-<NN>, en el orden del formato)
-- Los textos salen de los formatos originales (VND GROUP / Grupo Salvacon); las preguntas del botiquín van en mayúsculas normales y sin punto final.
-- Idempotente: INSERT ... ON CONFLICT (id) DO UPDATE (sin tocar active de las plantillas), vive en private.hse_seed_catalog()
-- para poder reaplicarlo; solo postgres/service_role la ejecutan.
-- Requiere la migración 20261217100000_hse_records.sql (tablas y private.uuid_v5).
SET LOCAL search_path = public;

-- Cada pregunta es 'sección^etiqueta^banderas^tipo^opciones'. Banderas: N non_negotiable, V asks_validity, Q asks_quantity,
-- E asks_expiry, S asks_serial, D asks_dates. Tipo vacío = el de la plantilla; opciones solo para CHOICE/MULTI (JSON).
CREATE OR REPLACE FUNCTION private.hse_seed_catalog() RETURNS void
  LANGUAGE plpgsql SET search_path TO ''
AS $$
DECLARE
  ns constant uuid := '0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36';
BEGIN
  INSERT INTO public.hse_form_templates (id, code, version, official_code, title, frequency, scope, due_day, due_time, active)
  SELECT private.uuid_v5(ns, 'hse-template|' || v.code || '|' || v.version), v.code, v.version, v.official_code, v.title, v.frequency, v.scope, v.due_day, v.due_time, true
  FROM (VALUES
    ('SIGNOS_VITALES', '00', 'VND-F11-PLN-SST-02', 'Control de signos vitales',                           'DAILY',     'TEAM',   NULL::smallint, '20:00'::time),
    ('PLATICA',        '01', 'VND-F04-PLN-SST-02', 'Plática de seguridad (RS)',                           'DAILY',     'TEAM',   NULL,           '20:00'),
    ('CABECERA',       '01', 'VND-F09-PLN-SST-02', 'Lista de verificación de instalación de cabeceras',   'PER_TOWER', 'TEAM',   NULL,           '20:00'),
    ('VEHICULO',       '00', NULL,                 'Revisión de vehículo',                                'MONTHLY',   'TEAM',   6,              NULL),
    ('EPP',            '03', 'VND-F03-PLN-SST-02', 'Revisión de equipos',                                 'MONTHLY',   'PERSON', 6,              NULL),
    ('EXTINTOR',       '02', 'GS-F16-PLN-SST-02',  'Programa de revisión de los equipos contra incendios', 'MONTHLY',   'TEAM',   6,              NULL),
    ('BOTIQUIN',       '05', 'VND-F07-PLN-SST-02', 'Revisión botiquín completo',                          'MONTHLY',   'TEAM',   6,              NULL),
    ('CUERDA',         '00', 'VND-F19-PLN-SST-02', 'Inspección de cuerda',                                'MONTHLY',   'TEAM',   6,              NULL),
    ('REEMPLAZO_EPP',  '00', NULL,                 'Reemplazo de EPP',                                    'ON_DEMAND', 'PERSON', NULL,           NULL),
    ('PT',             '00', NULL,                 'Permiso de trabajo (PT)',                             'DAILY',     'TEAM',   NULL,           '20:00'),
    ('JSA_AST',        '00', NULL,                 'JSA / AST',                                           'DAILY',     'TEAM',   NULL,           '20:00'),
    ('LOTO',           '00', NULL,                 'LOTO (bloqueo y etiquetado)',                         'PER_TOWER', 'TEAM',   NULL,           '20:00')
  ) AS v(code, version, official_code, title, frequency, scope, due_day, due_time)
  -- active no se toca en un conflicto: si el portal desactivó un formato, reaplicar la siembra no lo reactiva.
  ON CONFLICT (id) DO UPDATE SET
    official_code = EXCLUDED.official_code, title = EXCLUDED.title, frequency = EXCLUDED.frequency,
    scope = EXCLUDED.scope, due_day = EXCLUDED.due_day, due_time = EXCLUDED.due_time, updated_at = now();

  INSERT INTO public.hse_checklist_items
    (id, template_id, section, position, item_code, label, answer_kind, options,
     asks_quantity, asks_expiry, asks_serial, asks_dates, asks_validity, non_negotiable)
  SELECT private.uuid_v5(ns, 'hse-item|' || s.code || '|' || s.version || '|' || s.prefix || '-' || lpad(x.pos::text, 2, '0')),
         private.uuid_v5(ns, 'hse-template|' || s.code || '|' || s.version),
         split_part(x.raw, '^', 1),
         x.pos,
         s.prefix || '-' || lpad(x.pos::text, 2, '0'),
         split_part(x.raw, '^', 2),
         coalesce(nullif(split_part(x.raw, '^', 4), ''), s.kind),
         nullif(split_part(x.raw, '^', 5), '')::jsonb,
         split_part(x.raw, '^', 3) LIKE '%Q%',
         split_part(x.raw, '^', 3) LIKE '%E%',
         split_part(x.raw, '^', 3) LIKE '%S%',
         split_part(x.raw, '^', 3) LIKE '%D%',
         split_part(x.raw, '^', 3) LIKE '%V%',
         split_part(x.raw, '^', 3) LIKE '%N%'
  FROM (VALUES
    ('VEHICULO', '00', 'VEH', 'OK_NOK_NA', ARRAY[
      'Documentos^Licencia de conducir^V',
      'Documentos^Póliza de seguro^V',
      'Documentos^Tarjeta de circulación^V',
      'Documentos^Verificación ambiental^V',
      'Documentos^Comprobante de último mantenimiento^V',
      'Elementos de puertas^Manijas',
      'Elementos de puertas^Seguros',
      'Elementos de puertas^Elevadores del cristal',
      'Elementos de puertas^Bisagras',
      'Elementos de exterior^Medallón',
      'Elementos de exterior^Parabrisas',
      'Elementos de exterior^Espejo retrovisor',
      'Elementos de exterior^Espejos laterales',
      'Elementos de exterior^Limpia parabrisas',
      'Elementos de exterior^Neumáticos',
      'Elementos de exterior^Rines',
      'Elementos de exterior^Tuercas/birlos de las llantas',
      'Elementos de exterior^Tapones de llantas',
      'Elementos de exterior^Tapón del tanque de combustible',
      'Elementos de exterior^Placas',
      'Elementos de exterior^Carrocería en buenas condiciones',
      'Combustible^Aceite de motor',
      'Combustible^Anticongelante',
      'Combustible^Gasolina/Diesel',
      'Combustible^Nivel del agua',
      'Combustible^Nivel de líquido de freno',
      'Elementos interior^Indicadores de tablero funcional (tacómetro, medidor de combustible, luces de alarma, etc.) / Indicadores operativos',
      'Elementos interior^Cinturones de seguridad^N',
      'Elementos interior^Asientos',
      'Elementos interior^Tapetes',
      'Elementos interior^Claxon^N',
      'Elementos interior^Clutch',
      'Elementos interior^Freno de servicio^N',
      'Elementos interior^Freno estacionario^N',
      'Elementos interior^Radio',
      'Elementos interior^Orden y limpieza de cabina',
      'Elementos interior^Manijas y elevadores de cristal',
      'Sistema de luces^Direccionales',
      'Sistema de luces^Luces intermitentes',
      'Sistema de luces^Luces cortas',
      'Sistema de luces^Luz baja y alta^N',
      'Sistema de luces^Luces de freno^N',
      'Sistema de luces^Luces reversas',
      'Sistema de luces^Calaveras delanteras',
      'Sistema de luces^Calaveras traseras',
      'Accesorios de seguridad^Neumático de repuesto',
      'Accesorios de seguridad^Extintor',
      'Accesorios de seguridad^Botiquín de primeros auxilios',
      'Accesorios de seguridad^Gato hidráulico y llave',
      'Accesorios de seguridad^Señalización de emergencia (triángulo de seguridad) o conos de seguridad',
      'Accesorios de seguridad^Alarma de retroceso']),
    ('EPP', '03', 'EPP', 'OK_NOK_NA', ARRAY[
      'Equipo^Casco con barbuquejo para trabajos en alturas^SD',
      'Equipo^Arnés^SD',
      'Equipo^Cabos de anclaje^SD',
      'Equipo^Anticaídas^SD',
      'Equipo^Posicionador de trabajo^SD',
      'Equipo^Retráctil^SD',
      'Equipo^Guantes de protección mecánica e impacto^SD',
      'Equipo^Guantes para cuerdas^SD',
      'Equipo^Mascarilla^SD',
      'Equipo^Lentes de seguridad^SD',
      'Equipo^Protectores auditivos^SD',
      'Equipo^Polainas o viboreras^SD',
      'Equipo^Chaleco de seguridad^SD',
      'Equipo^Rodilleras^SD',
      'Equipo^Linterna frontal^SD',
      'Equipo^Mosquetón (12)^SD',
      'Equipo^Cintas anti trauma^SD',
      'Equipo^Mochila o bolsa porta equipos^SD',
      'Equipo^Ropa de trabajo^SD',
      'Equipo^Calzado de seguridad^SD',
      'Equipo^Eslinga^SD',
      'Equipo^Dispositivo anticaída para línea flexible^SD',
      'Equipo^Absorbedor de energía^SD',
      'Equipo^Descensor autofrenante o de palanca^SD',
      'Equipo^Bloqueador tipo puño^SD',
      'Equipo^Pedal de ascensión^SD',
      'Equipo^Bloqueador ventral de sujeción^SD',
      'Equipo^Elemento de amarre^SD',
      'Equipo^Asiento para trabajos en alturas^SD',
      'Equipo^Sujetador de herramientas^SD',
      'Equipo^Polea simple^SD',
      'Equipo^Polea bloqueadora^SD',
      'Equipo^Bolsa porta herramientas^SD',
      'Equipo^Guantes dieléctricos clase 0^SD',
      'Equipo^Careta dieléctrica^SD',
      'Equipo^Traje contra arco eléctrico^SD']),
    ('BOTIQUIN', '05', 'BOT', 'OK_NOK_NA', ARRAY[
      'Material seco^Paquete de algodón torunda estéril^Q',
      'Material seco^Paquete de algodón absorbente^Q',
      'Material seco^Apósito de tela o vendas adhesivas^Q',
      'Material seco^Gasas de 10x10 cm^Q',
      'Material seco^Gasas de 5x7.5 cm^Q',
      'Material seco^Compresas de gasa de 10x10 cm^Q',
      'Material seco^Tela adhesiva^Q',
      'Material seco^Abatelenguas^Q',
      'Material seco^Gasa con algodón absorbente^Q',
      'Material seco^Vendas de rollo elástica de 10x5 cm^Q',
      'Material seco^Venda de rollo elástica de 5x5 cm^Q',
      'Material seco^Paquete de curitas^Q',
      'Material seco^Caja de isótopos^Q',
      'Material seco^Cinta micropore^Q',
      'Material líquido^Solución antiséptica^QE',
      'Material líquido^Agua oxigenada^QE',
      'Material líquido^Violeta de genciana/tintura de yodo^QE',
      'Material líquido^Alcohol^QE',
      'Material líquido^Jabón neutro líquido / jabón quirúrgico^QE',
      'Material líquido^Vaselina^QE',
      'Material líquido^Solución estéril inyectable/lava ojos^QE',
      'Adicionales^Gel antibacterial^QE',
      'Adicionales^Manta térmica^QE',
      'Adicionales^Compresa fría/caliente desechables^QE',
      'Equipo de protección personal^Guantes de látex^Q',
      'Equipo de protección personal^Cubrebocas^Q',
      'Instrumental^Tijeras Mayo recta^Q',
      'Instrumental^Pinza recta Kelly^Q',
      'Instrumental^Tijera de botón^Q',
      'Instrumental^Pinzas de disección sin dientes^Q',
      'Instrumental^Ligadura de hule^Q',
      'Instrumental^Jeringas desechables con agujas^Q',
      'Instrumental^Lava ojos^Q',
      'Instrumental^Férula moldeable^Q']),
    ('CUERDA', '00', 'CUE', 'BVRD_NA', ARRAY[
      'Observaciones previas^Comprobar la presencia y la legibilidad del número de serie y del marcado CE. Compruebe que no se haya superado la vida útil del producto. Compare con un aparato nuevo la ausencia de modificación o pérdida de un elemento.',
      'Observaciones previas^Comprobar que no se haya superado la vida útil del producto.',
      'Revisión del estado de la funda^Revisar el estado de la funda en toda la longitud de la cuerda. Asegurar que no presenta ningún corte, quemadura, hilos deshilachados, zonas despeluchadas o rastros de productos químicos.',
      'Revisión del estado del alma^Realizar un control táctil del alma, en toda la longitud de la cuerda, esto permitirá detectar las zonas donde el alma está deteriorada (puntos duros, abultamientos, zonas blandas o aplastadas).',
      'Revisión de las fundas plásticas y de los terminales cosidos^Comprobar el estado de las fundas plásticas (desgaste, cortes).',
      'Revisión de las fundas plásticas y de los terminales cosidos^Comprobar el estado de los terminales cosidos y de las costuras de seguridad (por encima/por debajo). Detecte cualquier hilo flojo, desgastado o cortado.']),
    ('CABECERA', '01', 'CAB', 'OK_NOK', ARRAY[
      'Listado de verificación^La cinta cosida se encuentra en buen estado, inspeccionados y dentro del periodo de su vida útil.',
      'Listado de verificación^Los conectores se encuentran en buen estado, inspeccionados y dentro del periodo de su vida útil.',
      'Listado de verificación^La cuerda se encuentra en buen estado, inspeccionados y dentro del periodo de su vida útil.',
      'Listado de verificación^El nudo de cabecera está bien hecho (bien tejido, no hay cuerdas sobrepuestas, el chicote sobrante es al menos del mismo tamaño del nudo).',
      'Listado de verificación^El tendido de cuerdas se encuentra protegido de aristas, bordes cortantes o tornillería que pudiera generar daños en la misma.',
      'Listado de verificación^Garantizar que la longitud de cuerda sea igual o mayor a la altura de la turbina y que estas lleguen al piso (para el caso de palas y/o torre).',
      'Listado de verificación^Estructura de anclaje de cabecera^^MULTI^["Orejetas de multiplicadora","Viga estructural de nacelle","Soporte de polipasto","Puntos fijos en exterior de nacelle"]',
      'Listado de verificación^Tipo de anclaje a utilizar con cinta^^MULTI^["Tipo canasta","Alondra","Ahorque","Otro"]',
      'Listado de verificación^Material de conector^^CHOICE^["Acero","Aluminio"]',
      'Listado de verificación^Tipo de conector^^CHOICE^["Manual","Dual-lock","Triact-lock","Ball-lock"]',
      'Listado de verificación^Diseño del conector^^CHOICE^["Simétrico","Asimétrico","Tipo pera"]',
      'Listado de verificación^Nudo de cabecera^^CHOICE^["Ocho simple","Ocho doble oreja","Nueve"]',
      'Listado de verificación^El tendido de trabajo requiere de^^MULTI^["Ecualización de carga","Desvío de cuerda","Fraccionamiento"]',
      'Listado de verificación^Ecualización, describa el punto auxiliar y el nudo utilizado.^^TEXT',
      'Listado de verificación^Desvío de cuerda, describa el punto auxiliar y verifique que el ángulo no sea menor a 120º.^^TEXT']),
    ('EXTINTOR', '02', 'EXT', 'OK_NOK_NA', ARRAY[
      'Revisión^Ubicación y accesibilidad',
      'Revisión^Señalizado',
      'Revisión^Precinto',
      'Revisión^Manómetro',
      'Revisión^Accionamiento',
      'Revisión^Daños físicos',
      'Revisión^Etiqueta informativa',
      'Revisión^Collarín'])
  ) AS s(code, version, prefix, kind, items)
  CROSS JOIN LATERAL unnest(s.items) WITH ORDINALITY AS x(raw, pos)
  ON CONFLICT (id) DO UPDATE SET
    template_id = EXCLUDED.template_id, section = EXCLUDED.section, position = EXCLUDED.position, item_code = EXCLUDED.item_code,
    label = EXCLUDED.label, answer_kind = EXCLUDED.answer_kind, options = EXCLUDED.options,
    asks_quantity = EXCLUDED.asks_quantity, asks_expiry = EXCLUDED.asks_expiry, asks_serial = EXCLUDED.asks_serial,
    asks_dates = EXCLUDED.asks_dates, asks_validity = EXCLUDED.asks_validity, non_negotiable = EXCLUDED.non_negotiable,
    updated_at = now();
END
$$;
COMMENT ON FUNCTION private.hse_seed_catalog() IS 'Siembra (UPSERT idempotente) el catálogo de los nueve formatos HSE con ids UUIDv5 deterministas';
REVOKE ALL ON FUNCTION private.hse_seed_catalog() FROM PUBLIC, anon, authenticated;

SELECT private.hse_seed_catalog();
