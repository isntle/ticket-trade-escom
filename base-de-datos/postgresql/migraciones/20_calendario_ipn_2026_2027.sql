-- Fuente oficial, modalidad escolarizada 2026–2027.
-- https://www.ipn.mx/assets/files/website/docs/inicio/calendarioipn-escolarizada.pdf
-- SHA-256 41fbef1614205ed61440fb8723512a92f19ad69bdea5e636ec336cc98153c094
-- Aplicar dentro de una transacción después de conservarPlazos().
DO $calendario$
BEGIN
  IF EXISTS (
    SELECT 1 FROM ticket_trade."PeriodoEscolar" p
    JOIN ticket_trade."SolicitudVerificacion" s USING(id_periodo_escolar)
    WHERE p.clave='PRUEBA_NO_CALENDARIO_IPN'
      AND (s.enviada_en AT TIME ZONE 'America/Mexico_City')::date NOT BETWEEN '2026-08-24' AND '2026-12-18'
  ) THEN
    RAISE EXCEPTION 'Revisa los expedientes históricos antes de sustituir el periodo provisional.';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM ticket_trade."PeriodoEscolar" WHERE clave='27/1') THEN
    UPDATE ticket_trade."PeriodoEscolar" SET clave='27/1',inicio='2026-08-24',fin='2026-12-18'
    WHERE clave='PRUEBA_NO_CALENDARIO_IPN';
  END IF;
END
$calendario$;
INSERT INTO ticket_trade."PeriodoEscolar"(clave,inicio,fin) VALUES
  ('27/1','2026-08-24','2026-12-18'),('27/2','2027-01-25','2027-06-22')
ON CONFLICT(clave) DO NOTHING;
DO $verificar$
BEGIN
  IF EXISTS (
    SELECT 1 FROM ticket_trade."PeriodoEscolar"
    WHERE (clave='27/1' AND (inicio<>'2026-08-24'::date OR fin<>'2026-12-18'::date))
       OR (clave='27/2' AND (inicio<>'2027-01-25'::date OR fin<>'2027-06-22'::date))
  ) THEN
    RAISE EXCEPTION 'Las fechas de los periodos existentes no coinciden con el calendario IPN. Revisa su historial antes de modificarlas.';
  END IF;
END
$verificar$;
INSERT INTO ticket_trade."DiaInhabil"(fecha,motivo)
SELECT fecha::date,'Vacaciones IPN, calendario escolarizado 2026–2027'
FROM (VALUES ('2026-08-01'::date,'2026-08-07'::date),
             ('2026-12-21'::date,'2026-12-31'::date),
             ('2027-03-22'::date,'2027-04-02'::date),
             ('2027-07-19'::date,'2027-08-06'::date)) AS rangos(inicio,fin)
CROSS JOIN LATERAL generate_series(inicio,fin,interval '1 day') fecha
ON CONFLICT(fecha) DO NOTHING;
INSERT INTO ticket_trade."DiaInhabil"(fecha,motivo)
SELECT fecha::date,'Descanso obligatorio o sindical IPN, calendario escolarizado 2026–2027'
FROM unnest(ARRAY['2026-09-16','2026-11-01','2026-11-02','2026-11-16','2026-12-25',
  '2027-01-01','2027-02-01','2027-03-15','2027-05-01','2027-05-05','2027-05-10','2027-05-15','2027-07-21']) fecha
ON CONFLICT(fecha) DO NOTHING;
