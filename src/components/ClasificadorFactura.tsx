'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  FileText,
  Globe,
  Upload,
  X,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Download,
  Folder,
  ShieldCheck,
  FileSpreadsheet,
  Search,
  Plus,
  Calculator,
  EyeOff,
  Scale,
  ShieldAlert,
} from 'lucide-react';

interface ClasificadorFacturaProps {
  accessToken: string;
  limiteAlcanzado: boolean;
  limiteConsultas?: number;
  carpetasDisponibles: string[];
  resultadoExterno?: any;
  onResultadoGuardado: (data: any) => void;
}

export default function ClasificadorFactura({
  accessToken,
  limiteAlcanzado,
  limiteConsultas,
  carpetasDisponibles,
  resultadoExterno,
  onResultadoGuardado,
}: ClasificadorFacturaProps) {
  const [archivosFactura, setArchivosFactura] = useState<File[]>([]);
  const [archivosCoo, setArchivosCoo] = useState<File[]>([]);
  const [carpeta, setCarpeta] = useState('');
  const [notas, setNotas] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<any>(null);
  const [filtroPartidas, setFiltroPartidas] = useState<'todas' | 'tratado' | 'general'>('todas');

  // Estados del Simulador de Contribuciones Multi-partida
  const [mostrarSimulador, setMostrarSimulador] = useState(false);
  const [tipoCambio, setTipoCambio] = useState('19.65');
  const [incrementables, setIncrementables] = useState('0');
  const [exentarDtaTlc, setExentarDtaTlc] = useState(true);
  const [prvFijo, setPrvFijo] = useState('330');

  const facturaInputRef = useRef<HTMLInputElement>(null);
  const cooInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resultadoExterno && resultadoExterno.tipo_dictamen === 'factura_multipartida') {
      setResultado(resultadoExterno);
      setFiltroPartidas('todas');
      setMostrarSimulador(false);
      setError(null);
    }
  }, [resultadoExterno]);

  const formatMoney = (num: number) =>
    Number(num || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const formatEntero = (num: number) =>
    Math.round(Number(num || 0)).toLocaleString('en-US');

  const parsearTasaIgi = (igiStr?: string) => {
    if (!igiStr) return 0;
    const limpio = String(igiStr).trim();
    if (/exent|^ex\.?$|prohibid/i.test(limpio)) return 0;
    const match = limpio.match(/(\d+(\.\d+)?)/);
    return match ? parseFloat(match[1]) / 100 : 0;
  };

  const getEstilosSemaforo = (nivel?: string) => {
    const limpio = String(nivel || '').toLowerCase();
    if (limpio === 'rojo') {
      return {
        card: 'bg-rose-50/80 border-rose-200 border-t-4 border-t-rose-600',
        badge: 'bg-rose-600 text-white',
        label: 'Riesgo Alto',
      };
    }
    if (limpio === 'amarillo') {
      return {
        card: 'bg-amber-50/80 border-amber-200 border-t-4 border-t-amber-500',
        badge: 'bg-amber-500 text-white',
        label: 'Por Validar',
      };
    }
    return {
      card: 'bg-emerald-50/60 border-emerald-200 border-t-4 border-t-emerald-600',
      badge: 'bg-emerald-600 text-white',
      label: 'Sin Riesgo',
    };
  };

  const agregarArchivos = (
    nuevos: FileList | null,
    actuales: File[],
    setter: React.Dispatch<React.SetStateAction<File[]>>
  ) => {
    if (!nuevos || nuevos.length === 0) return;
    const combinados = [...actuales];
    for (const file of Array.from(nuevos)) {
      const yaExiste = combinados.some((f) => f.name === file.name && f.size === file.size);
      if (!yaExiste) combinados.push(file);
    }
    setter(combinados);
    setError(null);
  };

  const quitarArchivo = (
    index: number,
    setter: React.Dispatch<React.SetStateAction<File[]>>
  ) => {
    setter((prev) => prev.filter((_, i) => i !== index));
  };

  const pesoTotalBytes =
    archivosFactura.reduce((acc, f) => acc + f.size, 0) +
    archivosCoo.reduce((acc, f) => acc + f.size, 0);
  const pesoTotalMB = (pesoTotalBytes / (1024 * 1024)).toFixed(2);
  const excedePeso = pesoTotalBytes > 4.2 * 1024 * 1024;

  const handleClasificarFactura = async (e: React.FormEvent) => {
    e.preventDefault();
    if (archivosFactura.length === 0) {
      setError('Adjunta al menos una Factura Comercial (PDF, Excel o imagen) para iniciar la pre-clasificación.');
      return;
    }

    if (excedePeso) {
      setError('Los archivos superan 4.2 MB en conjunto. Comprime los archivos antes de subirlos.');
      return;
    }

    setCargando(true);
    setError(null);
    setResultado(null);

    try {
      const formData = new FormData();
      for (const file of archivosFactura) {
        formData.append('factura', file);
      }
      for (const file of archivosCoo) {
        formData.append('certificadoOrigen', file);
      }
      if (carpeta.trim()) formData.append('carpeta', carpeta.trim());
      if (notas.trim()) formData.append('notas', notas.trim());

      const res = await fetch('/api/clasificar-factura', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo clasificar la factura.');
      }

      setResultado(data);
      setFiltroPartidas('todas');
      setMostrarSimulador(false);
      onResultadoGuardado(data);
    } catch (err: any) {
      setError(err.message || 'Error al procesar la factura.');
    } finally {
      setCargando(false);
    }
  };

  const exportarCSV = () => {
    if (!resultado?.partidas?.length) return;
    const encabezados = [
      'Grupo',
      'SKUs / Estilos',
      'Descripción (ES)',
      'Origen',
      'HTS Origen',
      'Cantidad Artículos',
      'UM Comercial',
      'Precio Unitario Prom.',
      'Valor Total',
      'Fracción TIGIE',
      'NICO',
      'Validado TIGIE',
      'IGI General',
      'UMT',
      'Tratado Aplicable',
      'NOMs TIGIE',
      'Sustento',
      'Alertas',
    ];

    const escapar = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    const filas = resultado.partidas.map((p: any) => {
      const cant = Number(p.cantidad_total || 0);
      const val = Number(p.valor_total || 0);
      const unitario = cant > 0 ? (val / cant).toFixed(4) : '';
      return [
        p.numero_grupo,
        p.skus_incluidos,
        p.descripcion_es,
        p.pais_origen,
        p.hts_origen,
        cant,
        p.unidad_comercial,
        unitario,
        val,
        p.fraccion,
        p.nico,
        p.validado_tigie
          ? 'Vigente TIGIE'
          : p.sugerencia_subpartida
            ? 'Validada (Subpartida)'
            : 'Por validar',
        p.arancel_igi_general,
        p.unidad_medida_tigie,
        p.tratado_aplicable,
        Array.isArray(p.noms_tigie) ? p.noms_tigie.join(' | ') : '',
        p.sustento_breve,
        p.alerta_partida,
      ]
        .map(escapar)
        .join(',');
    });

    const csv = '\uFEFF' + [encabezados.map(escapar).join(','), ...filas].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const numFact = (resultado?.datos_factura?.numero_factura || 'factura').replace(/[^a-zA-Z0-9-_]/g, '_');
    a.download = `PreClasificacion_${numFact}_ComercIA.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const partidasTodas: any[] = Array.isArray(resultado?.partidas) ? resultado.partidas : [];
  const partidasVisibles = partidasTodas.filter((p: any) => {
    if (filtroPartidas === 'tratado') return Boolean(p.aplica_tratado);
    if (filtroPartidas === 'general') return !p.aplica_tratado;
    return true;
  });

  // Cálculos consolidados de contribuciones multi-partida
  const tcNum = Math.max(0.0001, parseFloat(tipoCambio) || 19.65);
  const incUsd = Math.max(0, parseFloat(incrementables) || 0);
  const prvNum = Math.max(0, parseFloat(prvFijo) || 0);
  const totalFacturaUsd =
    Number(resultado?.datos_factura?.total_factura) ||
    partidasTodas.reduce((acc, p) => acc + Number(p.valor_total || 0), 0);

  const desgloseContribuciones = partidasTodas.map((p: any) => {
    const valUsd = Number(p.valor_total || 0);
    const proporcion = totalFacturaUsd > 0 ? valUsd / totalFacturaUsd : 0;
    const incProrrateadoUsd = incUsd * proporcion;
    const vaMxn = (valUsd + incProrrateadoUsd) * tcNum;

    const tasaGeneral = parsearTasaIgi(p.arancel_igi_general);
    const tasaAplicada = p.aplica_tratado ? 0 : tasaGeneral;

    const igiMxn = vaMxn * tasaAplicada;
    const igiGeneralMxn = vaMxn * tasaGeneral;

    const dtaExento = Boolean(p.aplica_tratado && exentarDtaTlc);
    const dtaMxn = dtaExento ? 0 : vaMxn * 0.008;
    const dtaGeneralMxn = vaMxn * 0.008;

    const ivaMxn = (vaMxn + igiMxn + dtaMxn) * 0.16;
    const ivaGeneralMxn = (vaMxn + igiGeneralMxn + dtaGeneralMxn) * 0.16;

    return {
      numero_grupo: p.numero_grupo,
      fraccion: p.fraccion,
      descripcion_es: p.descripcion_es,
      aplica_tratado: Boolean(p.aplica_tratado),
      tasaGeneral,
      tasaAplicada,
      vaMxn,
      igiMxn,
      dtaMxn,
      ivaMxn,
      totalPartidaMxn: igiMxn + dtaMxn + ivaMxn,
      totalGeneralPartidaMxn: igiGeneralMxn + dtaGeneralMxn + ivaGeneralMxn,
    };
  });

  const sumaVaMxn = desgloseContribuciones.reduce((acc, r) => acc + r.vaMxn, 0);
  const sumaIgiMxn = desgloseContribuciones.reduce((acc, r) => acc + r.igiMxn, 0);
  const sumaDtaMxn = desgloseContribuciones.reduce((acc, r) => acc + r.dtaMxn, 0);
  const sumaIvaMxn = desgloseContribuciones.reduce((acc, r) => acc + r.ivaMxn, 0);
  const totalContribucionesMxn = sumaIgiMxn + sumaDtaMxn + sumaIvaMxn + prvNum;
  const totalSinTratadoMxn =
    desgloseContribuciones.reduce((acc, r) => acc + r.totalGeneralPartidaMxn, 0) + prvNum;
  const ahorroTlcMxn = Math.max(0, totalSinTratadoMxn - totalContribucionesMxn);

  return (
    <div className="space-y-6">
      {/* FORMULARIO DE CARGA DE FACTURAS MULTI-PARTIDA */}
      <form onSubmit={handleClasificarFactura} className="no-print space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* CUADRO 1: FACTURAS COMERCIALES (MÚLTIPLES ARCHIVOS) */}
          <div
            onClick={() => facturaInputRef.current?.click()}
            className={`rounded-xl border-2 border-dashed p-4 transition-all cursor-pointer space-y-2.5 ${
              archivosFactura.length > 0
                ? 'border-blue-400 bg-blue-50/50'
                : 'border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/30'
            }`}
          >
            <input
              ref={facturaInputRef}
              type="file"
              multiple
              accept=".pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                agregarArchivos(e.target.files, archivosFactura, setArchivosFactura);
                e.target.value = '';
              }}
              className="hidden"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2.5 rounded-lg bg-blue-100 text-blue-700 shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900">
                    Factura(s) Comercial(es) *{' '}
                    <span className="text-blue-600 font-semibold">(1 o más archivos)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {archivosFactura.length === 0
                      ? 'Sube uno o varios PDF, Excel o fotos de la orden (ES / EN / ZH)'
                      : `${archivosFactura.length} archivo(s) · Clic para agregar otra factura`}
                  </p>
                </div>
              </div>
              {archivosFactura.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-bold shrink-0">
                  <Plus className="w-3 h-3" />
                  Añadir
                </span>
              )}
            </div>

            {archivosFactura.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                {archivosFactura.map((file, idx) => (
                  <span
                    key={`${file.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[11px] font-semibold text-blue-900 max-w-full"
                  >
                    <FileText className="w-3 h-3 text-blue-600 shrink-0" />
                    <span className="truncate max-w-[180px]">{file.name}</span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      ({(file.size / 1024).toFixed(0)} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() => quitarArchivo(idx, setArchivosFactura)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                      title="Quitar archivo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* CUADRO 2: CERTIFICADO(S) DE ORIGEN OPCIONALES */}
          <div
            onClick={() => cooInputRef.current?.click()}
            className={`rounded-xl border-2 border-dashed p-4 transition-all cursor-pointer space-y-2.5 ${
              archivosCoo.length > 0
                ? 'border-emerald-400 bg-emerald-50/50'
                : 'border-slate-300 bg-slate-50/70 hover:border-emerald-400 hover:bg-emerald-50/30'
            }`}
          >
            <input
              ref={cooInputRef}
              type="file"
              multiple
              accept=".pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                agregarArchivos(e.target.files, archivosCoo, setArchivosCoo);
                e.target.value = '';
              }}
              className="hidden"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2.5 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                  <Globe className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900">
                    Certificado(s) de Origen / C.O.O.{' '}
                    <span className="text-slate-400 font-normal">(Opcional)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {archivosCoo.length === 0
                      ? 'Cruza 1 a 1 qué partidas aplican T-MEC / TLC'
                      : `${archivosCoo.length} C.O.O. · Clic para agregar otro`}
                  </p>
                </div>
              </div>
              {archivosCoo.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                  <Plus className="w-3 h-3" />
                  Añadir
                </span>
              )}
            </div>

            {archivosCoo.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                {archivosCoo.map((file, idx) => (
                  <span
                    key={`${file.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[11px] font-semibold text-emerald-900 max-w-full"
                  >
                    <Globe className="w-3 h-3 text-emerald-600 shrink-0" />
                    <span className="truncate max-w-[180px]">{file.name}</span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      ({(file.size / 1024).toFixed(0)} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() => quitarArchivo(idx, setArchivosCoo)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                      title="Quitar C.O.O."
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* INDICADOR DE PESO TOTAL SI HAY ARCHIVOS */}
        {pesoTotalBytes > 0 && (
          <div className="flex items-center justify-end text-[11px]">
            <span className={excedePeso ? 'font-bold text-rose-600' : 'text-slate-500'}>
              Peso total adjunto: <strong>{pesoTotalMB} MB</strong> / 4.20 MB máx.
            </span>
          </div>
        )}

        {/* NOTAS OPCIONALES */}
        <input
          type="text"
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          placeholder="Notas técnicas opcionales (ej. insumos textiles para confección IMMEX, tela cardada 280 g/m²...)"
          className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-3.5 py-2.5 text-xs text-slate-800 placeholder-slate-400 outline-none"
        />

        {limiteAlcanzado && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Has utilizado tus <strong>{limiteConsultas}</strong> consultas disponibles. Contacta al administrador para ampliar tu plan.
            </span>
          </div>
        )}

        {/* CARPETA + BOTÓN EJECUTAR */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 flex-1 max-w-sm">
            <Folder className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              list="carpetas-sugeridas-factura"
              value={carpeta}
              onChange={(e) => setCarpeta(e.target.value)}
              maxLength={60}
              placeholder="Carpeta / Cliente / Referencia (opcional)"
              className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 outline-none"
            />
            <datalist id="carpetas-sugeridas-factura">
              {carpetasDisponibles.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          <button
            type="submit"
            disabled={cargando || limiteAlcanzado || excedePeso}
            className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm text-white bg-[#1E3A8A] hover:bg-blue-800 disabled:opacity-50 transition-all shadow-md shadow-blue-900/15 cursor-pointer shrink-0"
          >
            {cargando ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Clasificando Factura(s) y Validando TIGIE...</span>
              </>
            ) : (
              <>
                <Search className="w-4 h-4" />
                <span>
                  {archivosFactura.length > 1
                    ? `Clasificar ${archivosFactura.length} Facturas`
                    : 'Clasificar Factura Completa'}
                </span>
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </form>

      {/* REPORTE DE PRE-CLASIFICACIÓN MULTI-PARTIDA */}
      {resultado && (
        <section className="print-sheet rounded-2xl bg-white text-slate-900 p-6 sm:p-8 print:p-4 shadow-md border border-slate-200 space-y-6 print:space-y-4">
          {/* ENCABEZADO CORPORATIVO */}
          <div className="print-avoid-break rounded-xl bg-[#1E3A8A] text-white p-5 print:p-4 flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl print:text-base font-bold tracking-tight">
                  Pre-Clasificación de Factura Comercial
                </h2>
                {resultado.idioma_detectado &&
                  resultado.idioma_detectado.toLowerCase() !== 'español' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-100 border border-cyan-300/30 text-[10px] font-bold">
                      <Globe className="w-3 h-3" />
                      Traducido de: {resultado.idioma_detectado}
                    </span>
                  )}
              </div>
              <p className="text-[11px] uppercase tracking-widest text-blue-200">
                DICTAMEN MULTI-PARTIDA VALIDADO CONTRA TIGIE 2026 — COMERCIA+
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-blue-100">
                <span>
                  <strong>Factura(s):</strong> {resultado.datos_factura?.numero_factura || 'N/D'}
                </span>
                {resultado.datos_factura?.fecha_factura && (
                  <span>
                    <strong>Fecha:</strong> {resultado.datos_factura.fecha_factura}
                  </span>
                )}
                <span>
                  <strong>Proveedor:</strong> {resultado.datos_factura?.proveedor || 'N/D'}
                </span>
                {resultado.carpeta && (
                  <span>
                    <strong>Carpeta:</strong> {resultado.carpeta}
                  </span>
                )}
              </div>
            </div>

            <div className="sm:text-right print:text-right shrink-0">
              <div className="text-2xl print:text-xl font-extrabold font-mono">
                ${formatMoney(resultado.datos_factura?.total_factura)}{' '}
                <span className="text-sm font-bold text-blue-200">
                  {resultado.datos_factura?.moneda || 'USD'}
                </span>
              </div>
              <div className="text-[10px] uppercase tracking-widest text-blue-200">
                {resultado.resumen?.total_partidas || 0} GRUPOS ·{' '}
                {resultado.datos_factura?.total_renglones_originales || 0} RENGLONES
              </div>
            </div>
          </div>

          {/* KPI RESUMEN DE VALIDACIÓN Y TRATADOS */}
          <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3 print:gap-2">
            <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 p-3.5 print:p-2.5">
              <div className="text-[10px] font-bold text-blue-700 uppercase">Validación TIGIE 2026</div>
              <div className="text-lg print:text-base font-extrabold text-slate-900 mt-0.5">
                {resultado.resumen?.validados_tigie} / {resultado.resumen?.total_partidas}
              </div>
              <div className="text-[11px] text-slate-500">Fracciones vigentes en BD</div>
            </div>

            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3.5 print:p-2.5">
              <div className="text-[10px] font-bold text-emerald-700 uppercase">Con Tratado (TLC)</div>
              <div className="text-lg print:text-base font-extrabold text-emerald-800 mt-0.5">
                {resultado.resumen?.partidas_con_tratado} partidas
              </div>
              <div className="text-[11px] font-mono text-emerald-700">
                ${formatMoney(resultado.resumen?.valor_con_tratado)} {resultado.datos_factura?.moneda || 'USD'}
              </div>
            </div>

            <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3.5 print:p-2.5">
              <div className="text-[10px] font-bold text-amber-700 uppercase">Tarifa General</div>
              <div className="text-lg print:text-base font-extrabold text-amber-800 mt-0.5">
                {resultado.resumen?.partidas_tarifa_general} partidas
              </div>
              <div className="text-[11px] font-mono text-amber-700">
                ${formatMoney(resultado.resumen?.valor_tarifa_general)} {resultado.datos_factura?.moneda || 'USD'}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 print:p-2.5">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Certificado (C.O.O.)</div>
              <div className="text-sm font-extrabold text-slate-900 mt-1 truncate">
                {resultado.analisis_coo?.tratado_detectado || 'No adjunto'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {resultado.analisis_coo?.estatus_validez || 'Sin archivo'}
              </div>
            </div>
          </div>

          {/* SEMÁFORO PREVENTIVO DE RIESGO LEGAL CONSOLIDADO (LEY ADUANERA) */}
          {resultado.riesgo_legal && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 print:p-3 space-y-3 print:space-y-2">
              <div className="print-avoid-break flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                    <Scale className="w-4 h-4 text-indigo-700" />
                    Semáforo Preventivo de Riesgo Legal Consolidado (Ley Aduanera)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Evaluación previa al despacho de todas las partidas frente a las 3 principales causales de multa y embargo precautorio.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 print:grid-cols-3 gap-3 print:gap-2">
                {/* 1. DATOS INEXACTOS */}
                {(() => {
                  const item = resultado.riesgo_legal.datos_inexactos || {};
                  const st = getEstilosSemaforo(item.nivel);
                  const puntos: string[] = Array.isArray(item.puntos_preventivos)
                    ? item.puntos_preventivos
                    : [];
                  return (
                    <div
                      className={`print-avoid-break rounded-xl border p-3.5 print:p-2.5 flex flex-col justify-between gap-2 ${st.card}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-xs print:text-[11px] font-extrabold text-slate-900 leading-snug">
                            1. Datos Inexactos
                            <span className="block text-[10px] font-semibold text-slate-500">
                              Anexo 19 RGCE
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.badge}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        {puntos.length > 0 ? (
                          <ul className="list-disc list-inside text-[11px] print:text-[10px] text-slate-800 space-y-1">
                            {puntos.map((p, i) => (
                              <li key={i}>{p}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[11px] print:text-[10px] text-slate-700">
                            Partidas consistentes en valor, origen y catálogo TIGIE 2026.
                          </p>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-200/80 space-y-0.5">
                        <div className="text-[10px] font-bold text-slate-800">
                          Multa ref.: {item.multa_referencial || 'Sin riesgo aparente'}
                        </div>
                        <p className="text-[10px] print:text-[9px] text-slate-500 font-medium">
                          {item.fundamento || 'Art. 184 fr. III y 185 fr. II LA'}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                {/* 2. OMISIÓN DE IMPUESTOS Y CUOTAS COMPENSATORIAS */}
                {(() => {
                  const item = resultado.riesgo_legal.omision_contribuciones_cc || {};
                  const st = getEstilosSemaforo(item.nivel);
                  const puntos: string[] = Array.isArray(item.puntos_preventivos)
                    ? item.puntos_preventivos
                    : [];
                  return (
                    <div
                      className={`print-avoid-break rounded-xl border p-3.5 print:p-2.5 flex flex-col justify-between gap-2 ${st.card}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-xs print:text-[11px] font-extrabold text-slate-900 leading-snug">
                            2. Omisión de Impuestos y CC
                            <span className="block text-[10px] font-semibold text-slate-500">
                              IGI · IVA · Cuotas Comp.
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.badge}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        {item.aplica_cuota_compensatoria_posible && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-200/90 text-amber-950 text-[10px] font-extrabold">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Validar Cuota Compensatoria</span>
                          </div>
                        )}
                        {puntos.length > 0 ? (
                          <ul className="list-disc list-inside text-[11px] print:text-[10px] text-slate-800 space-y-1">
                            {puntos.map((p, i) => (
                              <li key={i}>{p}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[11px] print:text-[10px] text-slate-700">
                            Sin alertas específicas de omisión arancelaria o cuotas compensatorias.
                          </p>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-200/80 space-y-0.5">
                        <div className="text-[10px] font-bold text-slate-800">
                          Multa ref.: {item.multa_referencial || '130% a 150% contrib. omitida'}
                        </div>
                        <p className="text-[10px] print:text-[9px] text-slate-500 font-medium">
                          {item.fundamento || 'Art. 176 fr. I y 178 fr. I LA'}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                {/* 3. INCUMPLIMIENTO DE RRNAS / RIESGO PAMA */}
                {(() => {
                  const item = resultado.riesgo_legal.incumplimiento_rrnas || {};
                  const st = getEstilosSemaforo(item.nivel);
                  const puntos: string[] = Array.isArray(item.puntos_preventivos)
                    ? item.puntos_preventivos
                    : [];
                  return (
                    <div
                      className={`print-avoid-break rounded-xl border p-3.5 print:p-2.5 flex flex-col justify-between gap-2 ${st.card}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-xs print:text-[11px] font-extrabold text-slate-900 leading-snug">
                            3. Incumplimiento de RRNAs
                            <span className="block text-[10px] font-semibold text-slate-500">
                              NOMs · Permisos · PAMA
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.badge}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        {item.riesgo_pama && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold">
                            <ShieldAlert className="w-3 h-3 shrink-0" />
                            <span>Alerta: Riesgo de PAMA (Art. 151 LA)</span>
                          </div>
                        )}
                        {puntos.length > 0 ? (
                          <ul className="list-disc list-inside text-[11px] print:text-[10px] text-slate-800 space-y-1">
                            {puntos.map((p, i) => (
                              <li key={i}>{p}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[11px] print:text-[10px] text-slate-700">
                            Sin permisos previos ni NOMs críticas precargadas para las partidas analizadas.
                          </p>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-200/80 space-y-0.5">
                        <div className="text-[10px] font-bold text-slate-800">
                          Multa ref.: {item.multa_referencial || '70% a 100% / 2%–10% NOM'}
                        </div>
                        <p className="text-[10px] print:text-[9px] text-slate-500 font-medium">
                          {item.fundamento || 'Art. 176 fr. II, 178 fr. IV y 151 fr. II LA'}
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* RESUMEN DE C.O.O. SI EXISTE */}
          {resultado.analisis_coo?.presente && resultado.analisis_coo?.observaciones && (
            <div className="print-avoid-break rounded-xl bg-emerald-50/60 border border-emerald-200 border-l-4 border-l-emerald-600 p-3.5 text-xs text-slate-700 flex items-start gap-2.5">
              <Globe className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-900">
                  Cruce de Certificado de Origen ({resultado.analisis_coo.tratado_detectado}
                  {resultado.analisis_coo.vigencia ? ` · ${resultado.analisis_coo.vigencia}` : ''}):
                </strong>{' '}
                {resultado.analisis_coo.observaciones}
              </div>
            </div>
          )}

          {/* FILTROS RÁPIDOS DE TABLA */}
          <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              Desglose Arancelario 1 a 1 por HTS y Origen ({partidasVisibles.length})
            </h3>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setFiltroPartidas('todas')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  filtroPartidas === 'todas' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Todas ({resultado.partidas?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setFiltroPartidas('tratado')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  filtroPartidas === 'tratado' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                Con TLC ({resultado.resumen?.partidas_con_tratado || 0})
              </button>
              <button
                type="button"
                onClick={() => setFiltroPartidas('general')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  filtroPartidas === 'general' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                Tarifa General ({resultado.resumen?.partidas_tarifa_general || 0})
              </button>
            </div>
          </div>

          {/* TABLA MULTI-PARTIDA */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-white uppercase text-[10px]">
                <tr>
                  <th className="p-2.5">#</th>
                  <th className="p-2.5">Fracción / NICO</th>
                  <th className="p-2.5">Mercancía (ES) & SKUs</th>
                  <th className="p-2.5">Origen / HTS</th>
                  <th className="p-2.5 text-right">Artículos / Valor</th>
                  <th className="p-2.5">IGI / Tratado</th>
                  <th className="p-2.5">NOMs & Alertas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {partidasVisibles.map((p: any, idx: number) => {
                  const cant = Number(p.cantidad_total || 0);
                  const val = Number(p.valor_total || 0);
                  const precioUnitario = cant > 0 ? val / cant : 0;

                  return (
                    <tr key={idx} className="hover:bg-slate-50/70 align-top">
                      <td className="p-2.5 font-mono font-bold text-slate-500">{p.numero_grupo}</td>
                      <td className="p-2.5 whitespace-nowrap">
                        <div className="font-mono font-extrabold text-blue-800">{p.fraccion}</div>
                        <div className="text-[10px] text-slate-500">
                          NICO: <strong>{p.nico}</strong> · {p.unidad_medida_tigie}
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            p.validado_tigie
                              ? 'bg-emerald-100 text-emerald-800'
                              : p.sugerencia_subpartida
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {p.validado_tigie ? (
                            <>
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              Vigente TIGIE
                            </>
                          ) : p.sugerencia_subpartida ? (
                            <>
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              Validada (Subpartida)
                            </>
                          ) : (
                            'Por validar'
                          )}
                        </span>
                      </td>
                      <td className="p-2.5 max-w-xs space-y-1">
                        <div className="font-semibold text-slate-900">{p.descripcion_es}</div>
                        {p.skus_incluidos && (
                          <div className="text-[10px] font-mono text-slate-500">{p.skus_incluidos}</div>
                        )}
                        {p.sustento_breve && (
                          <div className="text-[10px] text-slate-600 italic">{p.sustento_breve}</div>
                        )}
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
                            p.pais_origen === 'CN' || p.pais_origen === 'CHN'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {p.pais_origen}
                        </span>
                        {p.hts_origen && (
                          <div className="text-[10px] font-mono text-slate-500 mt-1">
                            HTS: {p.hts_origen}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 text-right whitespace-nowrap font-mono space-y-0.5">
                        <div className="font-bold text-slate-900">${formatMoney(val)}</div>
                        <div className="text-[10px] font-semibold text-blue-800">
                          {cant.toLocaleString('en-US')} {p.unidad_comercial || 'EA'}
                        </div>
                        {cant > 0 && (
                          <div className="text-[9px] text-slate-400">
                            ${precioUnitario.toFixed(2)} / {p.unidad_comercial || 'EA'}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 space-y-1 max-w-[150px]">
                        <div className="text-[11px] font-bold text-slate-800 whitespace-nowrap">
                          TIGIE: {p.arancel_igi_general}
                        </div>
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold leading-tight whitespace-normal ${
                            p.aplica_tratado
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {p.tratado_aplicable}
                        </span>
                      </td>
                      <td className="p-2.5 max-w-[200px] space-y-1">
                        {Array.isArray(p.noms_tigie) && p.noms_tigie.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {p.noms_tigie.map((nom: string, nIdx: number) => (
                              <span
                                key={nIdx}
                                className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[9px] font-bold"
                              >
                                {nom}
                              </span>
                            ))}
                          </div>
                        )}
                        {p.alerta_partida ? (
                          <p className="text-[10px] text-amber-800">{p.alerta_partida}</p>
                        ) : (
                          (!p.noms_tigie || p.noms_tigie.length === 0) && (
                            <span className="text-[10px] text-slate-400">Sin alertas</span>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* SIMULADOR DE CONTRIBUCIONES MULTI-PARTIDA (OPCIONAL) */}
          {!mostrarSimulador ? (
            <div className="no-print rounded-xl border border-dashed border-blue-300 bg-blue-50/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-blue-100 text-blue-700">
                  <Calculator className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    ¿Necesitas estimar impuestos y contribuciones de toda la factura?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Calcula IGI, DTA, IVA, PRV y el ahorro por preferencias TLC partida por partida.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMostrarSimulador(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors shadow-xs shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Incluir cálculo de contribuciones</span>
              </button>
            </div>
          ) : (
            <div className="print-avoid-break rounded-xl border border-blue-200 bg-blue-50/40 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-blue-200/80 pb-3">
                <div className="flex items-center gap-2">
                  <Calculator className="w-5 h-5 text-blue-700 shrink-0" />
                  <h3 className="text-sm font-extrabold text-blue-900 uppercase tracking-wide">
                    Estimación Consolidada de Contribuciones (Multi-partida)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setMostrarSimulador(false)}
                  className="no-print inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 px-2.5 py-1 rounded-full transition-colors cursor-pointer self-start sm:self-auto"
                >
                  <EyeOff className="w-3 h-3" />
                  <span>Ocultar cálculo</span>
                </button>
              </div>

              {/* PARÁMETROS DEL CÁLCULO */}
              <div className="no-print grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                    Tipo de Cambio DOF (MXN)
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    value={tipoCambio}
                    onChange={(e) => setTipoCambio(e.target.value)}
                    className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                    Incrementables ({resultado.datos_factura?.moneda || 'USD'})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={incrementables}
                    onChange={(e) => setIncrementables(e.target.value)}
                    className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                    PRV Fijo (MXN)
                  </label>
                  <input
                    type="number"
                    step="1"
                    value={prvFijo}
                    onChange={(e) => setPrvFijo(e.target.value)}
                    className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-mono font-bold text-slate-900 outline-none focus:border-blue-600"
                  />
                </div>
                <div className="pb-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exentarDtaTlc}
                      onChange={(e) => setExentarDtaTlc(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Exentar DTA en partidas TLC</span>
                  </label>
                </div>
              </div>

              {/* RESUMEN TRIBUTARIO CONSOLIDADO */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-center">
                <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Valor Aduana</div>
                  <div className="text-xs font-mono font-extrabold text-slate-900 mt-0.5">
                    ${formatMoney(sumaVaMxn)}
                  </div>
                </div>
                <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">IGI Total</div>
                  <div className="text-xs font-mono font-extrabold text-slate-900 mt-0.5">
                    ${formatMoney(sumaIgiMxn)}
                  </div>
                </div>
                <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">DTA Total</div>
                  <div className="text-xs font-mono font-extrabold text-slate-900 mt-0.5">
                    ${formatMoney(sumaDtaMxn)}
                  </div>
                </div>
                <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">IVA (16%)</div>
                  <div className="text-xs font-mono font-extrabold text-slate-900 mt-0.5">
                    ${formatMoney(sumaIvaMxn)}
                  </div>
                </div>
                <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">PRV</div>
                  <div className="text-xs font-mono font-extrabold text-slate-900 mt-0.5">
                    ${formatMoney(prvNum)}
                  </div>
                </div>
                <div className="rounded-lg bg-blue-900 text-white p-2.5">
                  <div className="text-[10px] font-bold text-blue-200 uppercase">Total Aduana MXN</div>
                  <div className="text-xs font-mono font-extrabold mt-0.5">
                    ${formatMoney(totalContribucionesMxn)}
                  </div>
                </div>
              </div>

              {ahorroTlcMxn > 0 && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-900">
                    Ahorro estimado por aplicación de Tratado (TLC / T-MEC) frente a Tarifa General:
                  </span>
                  <span className="font-mono font-extrabold text-emerald-700">
                    ${formatMoney(ahorroTlcMxn)} MXN
                  </span>
                </div>
              )}

              {/* DESGLOSE POR PARTIDA */}
              <div className="overflow-x-auto rounded-lg border border-blue-200 bg-white">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-blue-900 text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2">#</th>
                      <th className="p-2">Fracción</th>
                      <th className="p-2 text-right">VA (MXN)</th>
                      <th className="p-2 text-right">IGI</th>
                      <th className="p-2 text-right">DTA</th>
                      <th className="p-2 text-right">IVA 16%</th>
                      <th className="p-2 text-right">Subtotal MXN</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {desgloseContribuciones.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="p-2 font-bold text-slate-500">{row.numero_grupo}</td>
                        <td className="p-2">
                          <span className="font-bold text-blue-800">{row.fraccion}</span>{' '}
                          <span className="font-sans text-[10px] text-slate-500">
                            ({row.aplica_tratado ? '0% TLC' : `${(row.tasaAplicada * 100).toFixed(0)}%`})
                          </span>
                        </td>
                        <td className="p-2 text-right">${formatEntero(row.vaMxn)}</td>
                        <td className="p-2 text-right">${formatMoney(row.igiMxn)}</td>
                        <td className="p-2 text-right">${formatMoney(row.dtaMxn)}</td>
                        <td className="p-2 text-right">${formatMoney(row.ivaMxn)}</td>
                        <td className="p-2 text-right font-bold text-slate-900">
                          ${formatMoney(row.totalPartidaMxn)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* OBSERVACIONES GENERALES */}
          {Array.isArray(resultado.observaciones_generales) &&
            resultado.observaciones_generales.length > 0 && (
              <div className="print-avoid-break rounded-xl bg-amber-50 border border-amber-200 border-l-4 border-l-amber-500 p-4 space-y-1.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  Observaciones Preventivas de la Factura
                </h3>
                <ul className="list-disc list-inside text-xs text-amber-900/90 space-y-1">
                  {resultado.observaciones_generales.map((obs: string, idx: number) => (
                    <li key={idx}>{obs}</li>
                  ))}
                </ul>
              </div>
            )}

          {/* BOTONES DE EXPORTACIÓN */}
          <div className="no-print flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={exportarCSV}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Exportar Tabla Excel / CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-cyan-400" />
              <span>Descargar / Imprimir PDF</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}