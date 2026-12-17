'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  FileSearch,
  Upload,
  FileText,
  FileCheck2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  ShieldCheck,
  Scale,
  Download,
  Loader2,
  X,
  ClipboardCheck,
  Receipt,
  History,
  Search,
  Folder,
  FolderPlus,
  Check,
  Trash2,
  FolderOpen,
  ArrowUpRight
} from 'lucide-react';

interface AuditorPedimentoProps {
  accessToken: string;
  limiteAlcanzado: boolean;
  limiteConsultas?: number;
  onPerfilActualizado: (perfil: any) => void;
  onIrAExpediente?: () => void;
}

export default function AuditorPedimento({
  accessToken,
  limiteAlcanzado,
  limiteConsultas,
  onPerfilActualizado,
  onIrAExpediente,
}: AuditorPedimentoProps) {
  const [archivoPedimento, setArchivoPedimento] = useState<File | null>(null);
  const [archivosFactura, setArchivosFactura] = useState<File[]>([]);
  const [carpetaNueva, setCarpetaNueva] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reporte, setReporte] = useState<any>(null);

  // Estados de historial y carpetas
  const [historial, setHistorial] = useState<any[]>([]);
  const [busquedaHistorial, setBusquedaHistorial] = useState('');
  const [carpetaFiltro, setCarpetaFiltro] = useState<string>('__TODAS__');
  const [editandoCarpetaId, setEditandoCarpetaId] = useState<string | null>(null);
  const [textoCarpetaEdit, setTextoCarpetaEdit] = useState('');
  const [guardandoCarpeta, setGuardandoCarpeta] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  const pedimentoInputRef = useRef<HTMLInputElement>(null);
  const facturaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (accessToken) {
      cargarHistorial();
    }
  }, [accessToken]);

  const cargarHistorial = async () => {
    try {
      const res = await fetch('/api/auditar-pedimento', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setHistorial(Array.isArray(data.historial) ? data.historial : []);
      }
    } catch (e) {
      console.error('Error cargando historial de auditorías:', e);
    }
  };

  const formatMXN = (val: any) => {
    const num = Number(val);
    if (Number.isNaN(num)) return '$0.00';
    return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const handleAgregarFacturas = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const nuevos = Array.from(files);
    setArchivosFactura((prev) => {
      const combinados = [...prev];
      for (const f of nuevos) {
        const yaExiste = combinados.some((e) => e.name === f.name && e.size === f.size);
        if (!yaExiste) combinados.push(f);
      }
      return combinados;
    });
    if (facturaInputRef.current) facturaInputRef.current.value = '';
  };

  const handleQuitarFactura = (idx: number) => {
    setArchivosFactura((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAuditar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!archivoPedimento) {
      setError('Por favor adjunta el PDF o fotografía del pedimento para auditar.');
      return;
    }

    setCargando(true);
    setError(null);
    setReporte(null);

    try {
      const formData = new FormData();
      formData.append('pedimento', archivoPedimento);
      for (const f of archivosFactura) {
        formData.append('facturas', f);
      }
      if (carpetaNueva.trim()) {
        formData.append('carpeta', carpetaNueva.trim());
      }

      const res = await fetch('/api/auditar-pedimento', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo completar la auditoría del pedimento.');
      }

      setReporte(data);
      if (data.perfil_actualizado) {
        onPerfilActualizado(data.perfil_actualizado);
      }
      cargarHistorial();
    } catch (err: any) {
      setError(err.message || 'Error al analizar el documento.');
    } finally {
      setCargando(false);
    }
  };

  const handleGuardarCarpeta = async (id: string) => {
    setGuardandoCarpeta(true);
    try {
      const res = await fetch('/api/auditar-pedimento', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ id, carpeta: textoCarpetaEdit.trim() }),
      });

      if (res.ok) {
        const data = await res.json();
        setHistorial((prev) =>
          prev.map((item) => (item.id === id ? { ...item, carpeta: data.carpeta } : item))
        );
        if (reporte?.id === id) {
          setReporte((prev: any) => (prev ? { ...prev, carpeta: data.carpeta } : prev));
        }
        setEditandoCarpetaId(null);
        setTextoCarpetaEdit('');
      }
    } catch (e) {
      console.error('Error actualizando carpeta:', e);
    } finally {
      setGuardandoCarpeta(false);
    }
  };

  const handleEliminarHistorial = async (id: string) => {
    const confirmar = window.confirm('¿Seguro que deseas eliminar esta auditoría del historial?');
    if (!confirmar) return;

    setEliminandoId(id);
    try {
      const res = await fetch(`/api/auditar-pedimento?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      if (res.ok) {
        setHistorial((prev) => prev.filter((item) => item.id !== id));
        if (reporte?.id === id) setReporte(null);
      }
    } catch (e) {
      console.error('Error eliminando auditoría:', e);
    } finally {
      setEliminandoId(null);
    }
  };

  const getBadgeEstatus = (estatus?: string) => {
    const limpio = (estatus || '').toLowerCase();
    if (limpio.includes('aprobado')) {
      return 'bg-emerald-500/20 text-emerald-100 border-emerald-300/40';
    }
    if (limpio.includes('alto') || limpio.includes('riesgo')) {
      return 'bg-rose-500/25 text-rose-100 border-rose-300/40';
    }
    return 'bg-amber-400/20 text-amber-100 border-amber-300/40';
  };

  const getBadgeEstatusClaro = (estatus?: string) => {
    const limpio = (estatus || '').toLowerCase();
    if (limpio.includes('aprobado')) return 'bg-emerald-100 text-emerald-800';
    if (limpio.includes('alto') || limpio.includes('riesgo')) return 'bg-rose-100 text-rose-800';
    return 'bg-amber-100 text-amber-800';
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

  // Carpetas únicas y filtrado del historial
  const carpetasDisponibles: string[] = Array.from(
    new Set(
      historial
        .map((item) => (typeof item.carpeta === 'string' ? item.carpeta.trim() : ''))
        .filter((c) => c !== '')
    )
  ).sort((a, b) => a.localeCompare(b, 'es'));

  const historialFiltrado = historial.filter((item) => {
    const carpetaItem = typeof item.carpeta === 'string' ? item.carpeta.trim() : '';
    if (carpetaFiltro === '__SIN_CARPETA__' && carpetaItem !== '') return false;
    if (
      carpetaFiltro !== '__TODAS__' &&
      carpetaFiltro !== '__SIN_CARPETA__' &&
      carpetaItem !== carpetaFiltro
    ) {
      return false;
    }

    const q = busquedaHistorial.trim().toLowerCase();
    if (!q) return true;
    return (
      String(item.numero_pedimento || '').toLowerCase().includes(q) ||
      String(item.rfc_importador || '').toLowerCase().includes(q) ||
      String(item.razon_social || '').toLowerCase().includes(q) ||
      String(item.clave_pedimento || '').toLowerCase().includes(q) ||
      String(item.archivo_pedimento || '').toLowerCase().includes(q) ||
      carpetaItem.toLowerCase().includes(q)
    );
  });

  const hallazgos: any[] = Array.isArray(reporte?.hallazgos) ? reporte.hallazgos : [];
  const criticosCount = hallazgos.filter((h) => String(h.severidad).toLowerCase().includes('crit')).length;
  const advertenciasCount = hallazgos.filter((h) => String(h.severidad).toLowerCase().includes('adv')).length;
  const okCount = hallazgos.filter((h) => String(h.severidad).toLowerCase() === 'ok').length;

  const enc = reporte?.encabezado || {};
  const contrib = reporte?.contribuciones_declaradas || {};
  const rl = reporte?.riesgo_legal || null;
  const incrementablesTotal =
    (Number(enc.fletes) || 0) +
    (Number(enc.seguros) || 0) +
    (Number(enc.embalajes) || 0) +
    (Number(enc.otros_incrementables) || 0);

  return (
    <div className="space-y-8">
      {/* TARJETA DE CARGA DE DOCUMENTOS */}
      <section className="no-print rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-sm">
        <div className="mb-6">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-bold uppercase tracking-wider mb-2">
            <FileSearch className="w-3.5 h-3.5" />
            Pre-Glosa Preventiva · Semáforo de Multas & Art. 59 LA
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Escáner y Auditor Preventivo de Pedimentos
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Sube tu pedimento (PDF o foto) y opcionalmente una o varias facturas comerciales (PDF, imagen o Excel) para cruzar valores, validar fracciones TIGIE 2026 y detectar riesgos de Datos Inexactos, Omisión de Impuestos/CC y RRNAs (PAMA).
          </p>
        </div>

        <form onSubmit={handleAuditar} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* CAMPO 1: PEDIMENTO OBLIGATORIO */}
            <div className="rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/30 p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-blue-100 text-blue-700">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">Pedimento Aduanal *</p>
                    <p className="text-[11px] text-slate-500">PDF, JPG, PNG o WebP (máx. 4 MB total)</p>
                  </div>
                </div>
                {archivoPedimento && (
                  <button
                    type="button"
                    onClick={() => {
                      setArchivoPedimento(null);
                      if (pedimentoInputRef.current) pedimentoInputRef.current.value = '';
                    }}
                    className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                    title="Quitar pedimento"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <input
                ref={pedimentoInputRef}
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setArchivoPedimento(e.target.files?.[0] || null)}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => pedimentoInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-white hover:bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-800 transition-colors cursor-pointer truncate"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {archivoPedimento ? archivoPedimento.name : 'Seleccionar archivo de Pedimento'}
                </span>
              </button>
            </div>

            {/* CAMPO 2: MÚLTIPLES FACTURAS COMERCIALES (PDF, IMAGEN O EXCEL/CSV) */}
            <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-slate-200/80 text-slate-700">
                    <Receipt className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Facturas Comerciales / COVE (Opcional · Múltiple)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Sube 1 o varias en PDF, Excel (.xlsx/.xls/.csv) o imagen
                    </p>
                  </div>
                </div>
                {archivosFactura.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setArchivosFactura([]);
                      if (facturaInputRef.current) facturaInputRef.current.value = '';
                    }}
                    className="text-[10px] font-semibold text-slate-400 hover:text-rose-600 px-1.5 py-0.5 cursor-pointer shrink-0"
                    title="Quitar todas las facturas"
                  >
                    Limpiar
                  </button>
                )}
              </div>

              {archivosFactura.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {archivosFactura.map((f, idx) => (
                    <span
                      key={`${f.name}-${idx}`}
                      className="inline-flex items-center gap-1 max-w-full px-2 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-medium text-slate-700"
                    >
                      <span className="truncate max-w-[180px]" title={f.name}>
                        {f.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleQuitarFactura(idx)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        title="Quitar archivo"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <input
                ref={facturaInputRef}
                type="file"
                multiple
                accept=".pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,image/jpeg,image/png,image/webp"
                onChange={(e) => handleAgregarFacturas(e.target.files)}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => facturaInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 transition-colors cursor-pointer truncate"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {archivosFactura.length > 0
                    ? `Agregar más facturas (${archivosFactura.length} seleccionada${archivosFactura.length > 1 ? 's' : ''})`
                    : 'Adjuntar Factura(s) (PDF / Excel) para cruzar'}
                </span>
              </button>
            </div>
          </div>

          {limiteAlcanzado && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Has utilizado tus <strong>{limiteConsultas}</strong> consultas disponibles. Contacta al administrador para ampliar tu plan.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <Folder className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                list="carpetas-auditor-sugeridas"
                value={carpetaNueva}
                onChange={(e) => setCarpetaNueva(e.target.value)}
                maxLength={60}
                placeholder="Carpeta / Cliente / Operación (opcional)"
                className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 outline-none"
              />
              <datalist id="carpetas-auditor-sugeridas">
                {carpetasDisponibles.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <button
              type="submit"
              disabled={cargando || !archivoPedimento || limiteAlcanzado}
              className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm text-white bg-[#1E3A8A] hover:bg-blue-800 disabled:opacity-50 transition-all shadow-md shadow-blue-900/15 cursor-pointer shrink-0"
            >
              {cargando ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Ejecutando Pre-Glosa...</span>
                </>
              ) : (
                <>
                  <FileSearch className="w-4 h-4" />
                  <span>Auditar Pedimento</span>
                </>
              )}
            </button>
          </div>
        </form>

        {error && (
          <div className="mt-5 rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* REPORTE DE AUDITORÍA PREVENTIVA */}
      {reporte && (
        <section className="print-sheet rounded-2xl bg-white text-slate-900 p-6 sm:p-8 print:p-4 shadow-md border border-slate-200 space-y-6 print:space-y-4">
          {/* ENCABEZADO DEL REPORTE */}
          <div className="print-avoid-break rounded-xl bg-[#1E3A8A] text-white p-5 print:p-4 flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="text-lg sm:text-xl print:text-base font-bold tracking-tight">
                Dictamen de Pre-Glosa y Auditoría Preventiva
              </h2>
              <p className="text-[11px] uppercase tracking-widest text-blue-200">
                REVISIÓN DE CUMPLIMIENTO ADUANERO — COMERCIA+
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-blue-100 font-mono">
                <span><strong>Pedimento:</strong> {enc.numero_pedimento || 'No visible'}</span>
                <span><strong>Clave:</strong> {enc.clave_pedimento || '-'} ({enc.tipo_operacion || '-'})</span>
                {enc.fecha_entrada_pago && <span><strong>Fecha:</strong> {enc.fecha_entrada_pago}</span>}
                {reporte.carpeta && (
                  <span className="font-sans"><strong>Carpeta:</strong> {reporte.carpeta}</span>
                )}
              </div>
            </div>

            <div className="flex sm:flex-col print:flex-col items-center sm:items-end print:items-end justify-between gap-2 shrink-0">
              <span className={`px-3 py-1 rounded-full text-xs font-bold border ${getBadgeEstatus(reporte.estatus_general)}`}>
                {reporte.estatus_general || 'Con Observaciones'}
              </span>
              {reporte.calificacion_cumplimiento !== undefined && (
                <div className="text-right">
                  <span className="text-2xl print:text-xl font-extrabold font-mono">{reporte.calificacion_cumplimiento}</span>
                  <span className="text-xs text-blue-200 font-semibold"> / 100 pts</span>
                </div>
              )}
            </div>
          </div>

          {/* RESUMEN EJECUTIVO */}
          {reporte.resumen_ejecutivo && (
            <div className="print-avoid-break rounded-xl bg-slate-50 border border-slate-200 p-4 print:p-3 text-xs text-slate-700 leading-relaxed">
              <strong className="text-slate-900 uppercase text-[11px] tracking-wider block mb-1">
                Resumen Ejecutivo
              </strong>
              {reporte.resumen_ejecutivo}
            </div>
          )}

          {/* SEMÁFORO DE RIESGO LEGAL Y ESTIMADOR DE MULTA EVITADA */}
          {rl && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 print:p-3 space-y-4 print:space-y-2.5">
              <div className="print-avoid-break flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                    <Scale className="w-4 h-4 text-indigo-700" />
                    Semáforo de Riesgo Legal (Ley Aduanera)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Evaluación preventiva de las 3 principales causales de infracción, multa y embargo precautorio.
                  </p>
                </div>

                {/* INDICADOR DE MULTA ESTIMADA EVITADA */}
                <div
                  className={`rounded-xl px-4 py-2.5 print:px-3 print:py-1.5 border flex items-center gap-3 shrink-0 ${
                    (Number(rl.multa_total_evitada_mxn) || 0) > 0
                      ? 'bg-emerald-900 text-white border-emerald-800 shadow-sm'
                      : 'bg-white text-slate-800 border-slate-200'
                  }`}
                >
                  <ShieldCheck
                    className={`w-5 h-5 shrink-0 ${
                      (Number(rl.multa_total_evitada_mxn) || 0) > 0 ? 'text-emerald-300' : 'text-emerald-600'
                    }`}
                  />
                  <div>
                    <div
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        (Number(rl.multa_total_evitada_mxn) || 0) > 0 ? 'text-emerald-200' : 'text-slate-500'
                      }`}
                    >
                      Multa Estimada Evitada
                    </div>
                    <div className="text-sm sm:text-base print:text-sm font-mono font-extrabold leading-tight">
                      {formatMXN(rl.multa_total_evitada_mxn || 0)} MXN
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 print:grid-cols-3 gap-3 print:gap-2">
                {/* 1. DATOS INEXACTOS */}
                {(() => {
                  const item = rl.datos_inexactos || {};
                  const st = getEstilosSemaforo(item.nivel);
                  const hallazgosClave: string[] = Array.isArray(item.hallazgos_clave) ? item.hallazgos_clave : [];
                  return (
                    <div className={`print-avoid-break rounded-xl border p-3.5 print:p-2.5 flex flex-col justify-between gap-2.5 ${st.card}`}>
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-xs print:text-[11px] font-extrabold text-slate-900 leading-snug">
                            1. Datos Inexactos
                            <span className="block text-[10px] font-semibold text-slate-500">Anexo 19 RGCE</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.badge}`}>
                            {st.label}
                          </span>
                        </div>

                        {hallazgosClave.length > 0 ? (
                          <ul className="list-disc list-inside text-[11px] print:text-[10px] text-slate-800 space-y-1">
                            {hallazgosClave.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[11px] print:text-[10px] text-slate-700">{item.nota_calculo || 'Sin hallazgos críticos.'}</p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between text-[11px] print:text-[10px]">
                          <span className="font-semibold text-slate-600">Multa orientativa:</span>
                          <span className="font-mono font-extrabold text-slate-900">
                            {formatMXN(item.multa_estimada_mxn || 0)}
                          </span>
                        </div>
                        <p className="text-[10px] print:text-[9px] text-slate-500 font-medium">{item.fundamento}</p>
                      </div>
                    </div>
                  );
                })()}

                {/* 2. OMISIÓN DE CONTRIBUCIONES Y CUOTAS COMPENSATORIAS */}
                {(() => {
                  const item = rl.omision_contribuciones_cc || {};
                  const st = getEstilosSemaforo(item.nivel);
                  const hallazgosClave: string[] = Array.isArray(item.hallazgos_clave) ? item.hallazgos_clave : [];
                  return (
                    <div className={`print-avoid-break rounded-xl border p-3.5 print:p-2.5 flex flex-col justify-between gap-2.5 ${st.card}`}>
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-xs print:text-[11px] font-extrabold text-slate-900 leading-snug">
                            2. Omisión de Impuestos y CC
                            <span className="block text-[10px] font-semibold text-slate-500">IGI · IVA · DTA · Cuotas</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.badge}`}>
                            {st.label}
                          </span>
                        </div>

                        {item.aplica_cuota_compensatoria_posible && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-200/90 text-amber-950 text-[10px] font-extrabold">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Validar Cuota Compensatoria</span>
                          </div>
                        )}

                        {hallazgosClave.length > 0 ? (
                          <ul className="list-disc list-inside text-[11px] print:text-[10px] text-slate-800 space-y-1">
                            {hallazgosClave.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[11px] print:text-[10px] text-slate-700">{item.nota_calculo || 'Sin indicios de omisión.'}</p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 space-y-1">
                        {(Number(item.contribucion_omitida_estimada_mxn) || 0) > 0 && (
                          <div className="flex items-center justify-between text-[10px] text-slate-600">
                            <span>Contribución omitida est.:</span>
                            <span className="font-mono font-bold">
                              {formatMXN(item.contribucion_omitida_estimada_mxn)}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-[11px] print:text-[10px]">
                          <span className="font-semibold text-slate-600">Multa orientativa:</span>
                          <span className="font-mono font-extrabold text-slate-900">
                            {formatMXN(item.multa_estimada_mxn || 0)}
                          </span>
                        </div>
                        <p className="text-[10px] print:text-[9px] text-slate-500 font-medium">{item.fundamento}</p>
                      </div>
                    </div>
                  );
                })()}

                {/* 3. INCUMPLIMIENTO DE RRNAS / RIESGO PAMA */}
                {(() => {
                  const item = rl.incumplimiento_rrnas || {};
                  const st = getEstilosSemaforo(item.nivel);
                  const hallazgosClave: string[] = Array.isArray(item.hallazgos_clave) ? item.hallazgos_clave : [];
                  return (
                    <div className={`print-avoid-break rounded-xl border p-3.5 print:p-2.5 flex flex-col justify-between gap-2.5 ${st.card}`}>
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-xs print:text-[11px] font-extrabold text-slate-900 leading-snug">
                            3. Incumplimiento de RRNAs
                            <span className="block text-[10px] font-semibold text-slate-500">NOMs · Permisos · PAMA</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${st.badge}`}>
                            {st.label}
                          </span>
                        </div>

                        {item.riesgo_pama && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold">
                            <ShieldAlert className="w-3 h-3 shrink-0" />
                            <span>Alerta: Riesgo de PAMA (Art. 151 LA)</span>
                          </div>
                        )}

                        {hallazgosClave.length > 0 ? (
                          <ul className="list-disc list-inside text-[11px] print:text-[10px] text-slate-800 space-y-1">
                            {hallazgosClave.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[11px] print:text-[10px] text-slate-700">{item.nota_calculo || 'Sin omisiones de RRNAs detectadas.'}</p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between text-[11px] print:text-[10px]">
                          <span className="font-semibold text-slate-600">Multa orientativa:</span>
                          <span className="font-mono font-extrabold text-slate-900">
                            {formatMXN(item.multa_estimada_mxn || 0)}
                          </span>
                        </div>
                        <p className="text-[10px] print:text-[9px] text-slate-500 font-medium">{item.fundamento}</p>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <p className="text-[10px] print:text-[9px] text-slate-500 italic">
                * Cálculo preventivo orientativo con base en los rangos de la Ley Aduanera (Arts. 151, 176, 178, 184 y 185 LA). No sustituye la determinación oficial ni la validación de tu agente aduanal.
              </p>
            </div>
          )}

          {/* DATOS DEL ENCABEZADO Y VALORACIÓN */}
          <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3 print:gap-2">
            <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-3 print:p-2">
              <div className="text-[10px] font-bold text-blue-700 uppercase">Importador / RFC</div>
              <div className="text-xs font-extrabold text-slate-900 mt-1 truncate" title={enc.razon_social || ''}>
                {enc.razon_social || 'No visible'}
              </div>
              <div className="text-[11px] font-mono text-slate-600">{enc.rfc_importador || '-'}</div>
            </div>
            <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-3 print:p-2">
              <div className="text-[10px] font-bold text-blue-700 uppercase">Incoterm & T.C.</div>
              <div className="text-xs font-extrabold text-slate-900 mt-1">
                {enc.incoterm || 'No visible'} · {enc.moneda_factura || 'USD'}
              </div>
              <div className="text-[11px] font-mono text-slate-600">TC: {enc.tipo_cambio || '-'}</div>
            </div>
            <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-3 print:p-2">
              <div className="text-[10px] font-bold text-blue-700 uppercase">Valor en Aduana</div>
              <div className="text-xs font-mono font-extrabold text-slate-900 mt-1">
                {formatMXN(enc.valor_aduana)} MXN
              </div>
              <div className="text-[11px] font-mono text-slate-600">
                USD: {formatMXN(enc.valor_dolares)}
              </div>
            </div>
            <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-3 print:p-2">
              <div className="text-[10px] font-bold text-blue-700 uppercase">Incrementables & COVE</div>
              <div className="text-xs font-mono font-extrabold text-slate-900 mt-1">
                {formatMXN(incrementablesTotal)}
              </div>
              <div className="text-[11px] font-mono text-slate-600 truncate" title={enc.cove_declarado || ''}>
                {enc.cove_declarado || 'Sin COVE visible'}
              </div>
            </div>
          </div>

          {/* CONTRIBUCIONES DECLARADAS */}
          <div className="print-avoid-break rounded-xl border border-slate-200 p-4 print:p-3 space-y-3">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
              Contribuciones Declaradas en Pedimento (MXN)
            </h3>
            <div className="grid grid-cols-3 sm:grid-cols-6 print:grid-cols-6 gap-2 text-center">
              {[
                { label: 'IGI', val: contrib.igi },
                { label: 'DTA', val: contrib.dta },
                { label: 'IVA', val: contrib.iva },
                { label: 'PRV', val: contrib.prv },
                { label: 'Otros', val: contrib.otros },
                { label: 'Total Efectivo', val: contrib.total_efectivo, destacado: true },
              ].map((c) => (
                <div
                  key={c.label}
                  className={`rounded-lg p-2.5 print:p-2 border ${
                    c.destacado ? 'bg-blue-900 text-white border-blue-900' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className={`text-[10px] font-bold uppercase ${c.destacado ? 'text-blue-200' : 'text-slate-500'}`}>
                    {c.label}
                  </div>
                  <div className="text-xs font-mono font-extrabold mt-0.5 whitespace-nowrap">
                    {formatMXN(c.val)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* CRUCE CONTRA FACTURA(S) COMERCIAL(ES) */}
          {reporte.cruce_factura?.realizado && (
            <div className="print-avoid-break rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 print:p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                  <FileCheck2 className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>Cruce Pedimento vs. Factura(s) ({reporte.archivos_analizados?.factura})</span>
                </h3>
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <span className={`px-2 py-0.5 rounded-full ${reporte.cruce_factura.coincide_valor ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                    Valor: {reporte.cruce_factura.coincide_valor ? 'Coincide' : 'Revisar'}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full ${reporte.cruce_factura.coincide_incoterm ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                    Incoterm: {reporte.cruce_factura.coincide_incoterm ? 'Coincide' : 'Revisar'}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full ${reporte.cruce_factura.coincide_moneda ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                    Moneda: {reporte.cruce_factura.coincide_moneda ? 'Coincide' : 'Revisar'}
                  </span>
                </div>
              </div>
              {Array.isArray(reporte.cruce_factura.diferencias_detectadas) &&
              reporte.cruce_factura.diferencias_detectadas.length > 0 ? (
                <ul className="list-disc list-inside text-xs text-indigo-950 space-y-1">
                  {reporte.cruce_factura.diferencias_detectadas.map((dif: string, i: number) => (
                    <li key={i}>{dif}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-emerald-800 font-medium">
                  No se detectaron discrepancias entre los datos principales del pedimento y la(s) factura(s) comercial(es).
                </p>
              )}
            </div>
          )}

          {/* HALLAZGOS DE PRE-GLOSA */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-blue-600" />
                Hallazgos y Observaciones de Pre-Glosa
              </h3>
              <div className="flex items-center gap-2 text-[11px] font-bold">
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                  {criticosCount} Críticos
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  {advertenciasCount} Advertencias
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  {okCount} Correctos
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              {hallazgos.map((h, idx) => {
                const sev = String(h.severidad || '').toLowerCase();
                const esCritico = sev.includes('crit');
                const esOk = sev === 'ok';
                const estilos = esCritico
                  ? 'bg-rose-50 border-rose-200 border-l-rose-600 text-rose-950'
                  : esOk
                    ? 'bg-emerald-50/70 border-emerald-200 border-l-emerald-600 text-emerald-950'
                    : 'bg-amber-50 border-amber-200 border-l-amber-500 text-amber-950';

                return (
                  <div key={idx} className={`print-avoid-break rounded-xl border border-l-4 p-3.5 print:p-2.5 space-y-1 ${estilos}`}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold">
                        {esCritico ? (
                          <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        ) : esOk ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        )}
                        <span>{h.titulo}</span>
                      </div>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-white/80 text-slate-700 border border-slate-200/80">
                        {h.categoria || 'Glosa'}
                      </span>
                    </div>
                    <p className="text-xs opacity-90">{h.detalle}</p>
                    {h.fundamento && (
                      <p className="text-[10px] font-semibold opacity-75">Fundamento: {h.fundamento}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* TABLA DE PARTIDAS VERIFICADAS CONTRA TIGIE 2026 */}
          {Array.isArray(reporte.partidas) && reporte.partidas.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                Partidas Extraídas y Validación TIGIE 2026 (Supabase)
              </h3>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 text-white uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">#</th>
                      <th className="p-2.5">Fracción / NICO</th>
                      <th className="p-2.5">Mercancía & Origen</th>
                      <th className="p-2.5 text-right">Valor Aduana</th>
                      <th className="p-2.5">IGI Ped. vs TIGIE</th>
                      <th className="p-2.5">NOMs / Padrones (BD)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {reporte.partidas.map((p: any, i: number) => {
                      const existe = p.verificacion_tigie?.existe;
                      const noms: string[] = p.verificacion_tigie?.noms_oficiales || [];
                      return (
                        <tr key={i} className="hover:bg-slate-50/70">
                          <td className="p-2.5 font-mono font-bold text-slate-500 align-top">
                            {p.secuencia || i + 1}
                          </td>
                          <td className="p-2.5 align-top whitespace-nowrap">
                            <div className="font-mono font-extrabold text-blue-800">{p.fraccion}</div>
                            <div className="text-[10px] text-slate-500">NICO: {p.nico}</div>
                            <span
                              className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                existe ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {existe ? 'Vigente TIGIE' : 'No en TIGIE'}
                            </span>
                          </td>
                          <td className="p-2.5 align-top max-w-xs">
                            <p className="font-medium text-slate-800">{p.descripcion || '-'}</p>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              Origen: <strong>{p.pais_origen || '-'}</strong> · Cant: {p.cantidad_umt || '-'} {p.umt || ''}
                            </p>
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-slate-800 align-top whitespace-nowrap">
                            {formatMXN(p.valor_aduana)}
                          </td>
                          <td className="p-2.5 align-top whitespace-nowrap">
                            <div className="text-slate-700">Ped: <strong>{p.igi_tasa_declarada || '-'}</strong></div>
                            <div className="text-blue-800">TIGIE: <strong>{p.verificacion_tigie?.igi_oficial || '-'}</strong></div>
                          </td>
                          <td className="p-2.5 align-top">
                            {noms.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {noms.map((nom, idx) => (
                                  <span
                                    key={idx}
                                    className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold"
                                  >
                                    {nom}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400">Sin NOM precargada</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CHECKLIST DE EXPEDIENTE ELECTRÓNICO (ART. 59 LA) */}
          {Array.isArray(reporte.checklist_expediente) && reporte.checklist_expediente.length > 0 && (
            <div className="print-avoid-break rounded-xl bg-slate-50 border border-slate-200 p-4 print:p-3 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                  <ClipboardCheck className="w-4 h-4 text-blue-600" />
                  Checklist de Expediente Electrónico (Art. 59 Ley Aduanera)
                </h3>
                {onIrAExpediente && (
                  <button
                    type="button"
                    onClick={onIrAExpediente}
                    className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition-colors cursor-pointer self-start sm:self-auto"
                    title="Abrir el módulo de Expediente Art. 59 para subir los soportes faltantes"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Completar en Expediente Art. 59</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-200/70">
                {reporte.checklist_expediente.map((item: any, idx: number) => {
                  const est = String(item.estado || '').toLowerCase();
                  const badge = est.includes('present')
                    ? 'bg-emerald-100 text-emerald-800'
                    : est.includes('falt')
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-amber-100 text-amber-800';
                  return (
                    <div key={idx} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-bold text-slate-900">{item.documento}</div>
                        <p className="text-[11px] text-slate-600">{item.nota}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.referencia_detectada && (
                          <span className="text-[10px] font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                            {item.referencia_detectada}
                          </span>
                        )}
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${badge}`}>
                          {item.estado}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="no-print flex justify-end pt-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-cyan-400" />
              <span>Descargar / Imprimir Reporte PDF</span>
            </button>
          </div>
        </section>
      )}

      {/* HISTORIAL DE AUDITORÍAS CON BUSCADOR Y CARPETAS */}
      <section className="no-print rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-extrabold text-slate-900">Mi Historial de Auditorías (Pre-Glosa)</h2>
            <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
              {historialFiltrado.length}
            </span>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busquedaHistorial}
              onChange={(e) => setBusquedaHistorial(e.target.value)}
              placeholder="Buscar pedimento, RFC o carpeta..."
              className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 pl-8 pr-8 py-1.5 text-xs text-slate-800 placeholder-slate-400 outline-none"
            />
            {busquedaHistorial && (
              <button
                type="button"
                onClick={() => setBusquedaHistorial('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* FILTRO DE CARPETAS */}
        {historial.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setCarpetaFiltro('__TODAS__')}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                carpetaFiltro === '__TODAS__'
                  ? 'bg-blue-900 text-white border-blue-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Todas ({historial.length})
            </button>

            {carpetasDisponibles.map((carp) => {
              const conteo = historial.filter((i) => (i.carpeta || '').trim() === carp).length;
              return (
                <button
                  key={carp}
                  type="button"
                  onClick={() => setCarpetaFiltro(carp)}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                    carpetaFiltro === carp
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-blue-50/70 text-blue-800 border-blue-200 hover:bg-blue-100/80'
                  }`}
                >
                  <Folder className="w-3 h-3" />
                  <span>{carp}</span>
                  <span className="opacity-75">({conteo})</span>
                </button>
              );
            })}

            {carpetasDisponibles.length > 0 && (
              <button
                type="button"
                onClick={() => setCarpetaFiltro('__SIN_CARPETA__')}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                  carpetaFiltro === '__SIN_CARPETA__'
                    ? 'bg-slate-700 text-white border-slate-700'
                    : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Sin carpeta
              </button>
            )}
          </div>
        )}

        {historial.length === 0 ? (
          <p className="text-xs text-slate-500">
            Aún no tienes auditorías guardadas. Cada pedimento que audites se guardará aquí automáticamente.
          </p>
        ) : historialFiltrado.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">No se encontraron auditorías con ese filtro.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {historialFiltrado.map((item) => (
              <div
                key={item.id}
                onClick={() => {
                  if (editandoCarpetaId === item.id) return;
                  if (item.reporte_completo) {
                    setReporte({
                      ...item.reporte_completo,
                      id: item.id,
                      carpeta: item.carpeta || null,
                    });
                  }
                }}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 px-3 rounded-xl transition-colors cursor-pointer"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-extrabold text-blue-700">
                      {item.numero_pedimento || 'Sin número'}
                    </span>
                    {item.clave_pedimento && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                        Clave: {item.clave_pedimento}
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getBadgeEstatusClaro(item.estatus_general)}`}>
                      {item.estatus_general || 'Revisado'}
                    </span>
                    {item.carpeta && editandoCarpetaId !== item.id && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                        <Folder className="w-3 h-3" />
                        {item.carpeta}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 truncate">
                    {item.razon_social || item.archivo_pedimento || 'Pedimento auditado'}
                    {item.rfc_importador ? ` · ${item.rfc_importador}` : ''}
                  </p>
                </div>

                <div
                  className="flex items-center justify-between sm:justify-end gap-3 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {editandoCarpetaId === item.id ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        list="carpetas-auditor-sugeridas"
                        value={textoCarpetaEdit}
                        onChange={(e) => setTextoCarpetaEdit(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleGuardarCarpeta(item.id);
                          if (e.key === 'Escape') setEditandoCarpetaId(null);
                        }}
                        maxLength={60}
                        placeholder="Nombre de carpeta..."
                        autoFocus
                        className="w-36 rounded-lg bg-white border border-blue-400 px-2 py-1 text-[11px] text-slate-800 outline-none"
                      />
                      <button
                        type="button"
                        disabled={guardandoCarpeta}
                        onClick={() => handleGuardarCarpeta(item.id)}
                        className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                        title="Guardar carpeta"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditandoCarpetaId(null)}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                        title="Cancelar"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditandoCarpetaId(item.id);
                          setTextoCarpetaEdit(item.carpeta || '');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold text-slate-500 hover:text-blue-700 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 transition-colors cursor-pointer"
                        title="Asignar o cambiar carpeta"
                      >
                        <FolderPlus className="w-3 h-3" />
                        <span>{item.carpeta ? 'Mover' : 'Carpeta'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={eliminandoId === item.id}
                        onClick={() => handleEliminarHistorial(item.id)}
                        className="inline-flex items-center justify-center p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                        title="Eliminar del historial"
                      >
                        {eliminandoId === item.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  )}

                  <div className="text-right">
                    <div className="text-xs font-mono font-bold text-slate-800">
                      {item.calificacion_cumplimiento ?? '-'} / 100
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {new Date(item.created_at).toLocaleDateString('es-MX', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}