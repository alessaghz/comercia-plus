'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  FileSpreadsheet,
  Upload,
  FileText,
  Truck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Download,
  Loader2,
  X,
  ClipboardCheck,
  Calculator,
  Edit3,
  ShieldCheck,
  Save,
  History,
  Search,
  Folder,
  FolderPlus,
  Check,
  Trash2
} from 'lucide-react';

interface AsistenteMVEProps {
  accessToken: string;
  limiteAlcanzado: boolean;
  limiteConsultas?: number;
  tipoCambioInicial?: string;
  onPerfilActualizado: (perfil: any) => void;
}

const ACCEPT_EXCEL_PDF_IMG =
  '.pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,image/jpeg,image/png,image/webp';

const crearPlantillaVacia = (tcInicial: number, carpeta?: string) => ({
  carpeta: carpeta?.trim() || null,
  datos_generales: {
    importador_razon_social: '',
    importador_rfc: '',
    proveedor_razon_social: '',
    proveedor_tax_id: '',
    proveedor_pais: '',
    numero_factura: '',
    fecha_factura: '',
    cove_referencia: '',
    incoterm: 'FOB',
    moneda: 'USD',
    tipo_cambio: tcInicial,
    metodo_valoracion: 'Valor de Transacción (Art. 64 LA)',
    existe_vinculacion: false,
    vinculacion_influyo_precio: false,
  },
  precio_pago: {
    tipo_pago: 'Precio Pagado',
    forma_pago: 'Transferencia Electrónica',
    fecha_pago_o_vencimiento: '',
    monto_factura: 0,
    descripcion_mercancia_resumen: '',
  },
  incrementables: {
    flete_internacional: 0,
    seguro: 0,
    embalajes_envases: 0,
    carga_descarga_manejo: 0,
    comisiones_corretaje: 0,
    regalias_licencias: 0,
    otros_incrementables: 0,
    detalle_otros: '',
  },
  decrementables: {
    flete_posterior_mexico: 0,
    seguro_posterior_mexico: 0,
    gastos_instalacion_armado: 0,
    contribuciones_incluidas: 0,
    otros_decrementables: 0,
  },
  alertas_validacion: [
    {
      severidad: 'OK',
      titulo: 'Hoja de trabajo manual lista',
      detalle: 'Captura los montos e incrementables conforme a tu factura y guía. El Valor en Aduana se recalcula en tiempo real.',
      fundamento: 'Art. 64, 65 y 66 Ley Aduanera',
    },
  ],
  edocument_checklist: [
    {
      documento: 'Factura Comercial / Documento Equivalente (COVE)',
      obligatorio: true,
      estado: 'Pendiente',
      nota: 'Debe coincidir en moneda, incoterm, importes y datos del proveedor.',
    },
    {
      documento: 'Documento de Transporte (BL / Guía Aérea / Carta Porte)',
      obligatorio: true,
      estado: 'Pendiente',
      nota: 'Soporte de flete internacional y fecha de entrada.',
    },
    {
      documento: 'Comprobante de Pago o Transferencia Bancaria',
      obligatorio: true,
      estado: 'Pendiente',
      nota: 'Requerido para acreditar Precio Pagado en VUCEM (Regla 1.5.1 RGCE).',
    },
    {
      documento: 'Comprobantes de Incrementables (Flete, Seguro, Embalajes)',
      obligatorio: false,
      estado: 'Si Aplica',
      nota: 'Obligatorio cuando el Incoterm es EXW, FCA o FOB.',
    },
  ],
});

export default function AsistenteMVE({
  accessToken,
  limiteAlcanzado,
  limiteConsultas,
  tipoCambioInicial = '19.5000',
  onPerfilActualizado,
}: AsistenteMVEProps) {
  const [archivoFactura, setArchivoFactura] = useState<File | null>(null);
  const [archivoTransporte, setArchivoTransporte] = useState<File | null>(null);
  const [notasUsuario, setNotasUsuario] = useState('');
  const [carpetaNueva, setCarpetaNueva] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mve, setMve] = useState<any>(null);

  // Guardado manual / edición (0 tokens)
  const [guardandoMve, setGuardandoMve] = useState(false);
  const [mensajeGuardado, setMensajeGuardado] = useState<string | null>(null);

  // Historial y carpetas
  const [historial, setHistorial] = useState<any[]>([]);
  const [busquedaHistorial, setBusquedaHistorial] = useState('');
  const [carpetaFiltro, setCarpetaFiltro] = useState<string>('__TODAS__');
  const [editandoCarpetaId, setEditandoCarpetaId] = useState<string | null>(null);
  const [textoCarpetaEdit, setTextoCarpetaEdit] = useState('');
  const [guardandoCarpeta, setGuardandoCarpeta] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  const facturaInputRef = useRef<HTMLInputElement>(null);
  const transporteInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (accessToken) {
      cargarHistorial();
    }
  }, [accessToken]);

  const cargarHistorial = async () => {
    try {
      const res = await fetch('/api/asistente-mve', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setHistorial(Array.isArray(data.historial) ? data.historial : []);
      }
    } catch (e) {
      console.error('Error cargando historial de MVE:', e);
    }
  };

  const num = (val: any) => {
    const n = parseFloat(String(val ?? '0'));
    return Number.isNaN(n) ? 0 : n;
  };

  const formatMoney = (val: number) =>
    val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const handleGenerarMVE = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!archivoFactura) {
      setError('Por favor adjunta la Factura Comercial o COVE (PDF, Excel o imagen) para extraer los datos.');
      return;
    }

    setCargando(true);
    setError(null);
    setMve(null);
    setMensajeGuardado(null);

    try {
      const formData = new FormData();
      formData.append('factura', archivoFactura);
      if (archivoTransporte) {
        formData.append('transporte', archivoTransporte);
      }
      if (notasUsuario.trim()) {
        formData.append('notas', notasUsuario.trim());
      }
      if (carpetaNueva.trim()) {
        formData.append('carpeta', carpetaNueva.trim());
      }
      if (tipoCambioInicial) {
        formData.append('tipoCambio', tipoCambioInicial);
      }

      const res = await fetch('/api/asistente-mve', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo generar la hoja de trabajo MVE.');
      }

      setMve(data);
      if (data.perfil_actualizado) {
        onPerfilActualizado(data.perfil_actualizado);
      }
      cargarHistorial();
    } catch (err: any) {
      setError(err.message || 'Error al procesar los documentos.');
    } finally {
      setCargando(false);
    }
  };

  const handleAbrirManual = () => {
    setError(null);
    setMensajeGuardado(null);
    setMve(crearPlantillaVacia(num(tipoCambioInicial) || 19.5, carpetaNueva));
  };

  const handleGuardarEnHistorial = async () => {
    if (!mve) return;
    setGuardandoMve(true);
    setMensajeGuardado(null);
    setError(null);

    try {
      const res = await fetch('/api/asistente-mve', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          id: mve.id || null,
          carpeta: mve.carpeta || carpetaNueva.trim() || null,
          datos_mve: mve,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo guardar la MVE.');
      }

      setMve((prev: any) => (prev ? { ...prev, id: data.id, carpeta: data.carpeta } : prev));
      setMensajeGuardado('Cambios guardados en tu historial');
      cargarHistorial();
      setTimeout(() => setMensajeGuardado(null), 3500);
    } catch (err: any) {
      setError(err.message || 'Error al guardar la hoja MVE.');
    } finally {
      setGuardandoMve(false);
    }
  };

  const handleGuardarCarpeta = async (id: string) => {
    setGuardandoCarpeta(true);
    try {
      const res = await fetch('/api/asistente-mve', {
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
        if (mve?.id === id) {
          setMve((prev: any) => (prev ? { ...prev, carpeta: data.carpeta } : prev));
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
    const confirmar = window.confirm('¿Seguro que deseas eliminar esta hoja MVE del historial?');
    if (!confirmar) return;

    setEliminandoId(id);
    try {
      const res = await fetch(`/api/asistente-mve?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      if (res.ok) {
        setHistorial((prev) => prev.filter((item) => item.id !== id));
        if (mve?.id === id) setMve(null);
      }
    } catch (e) {
      console.error('Error eliminando MVE:', e);
    } finally {
      setEliminandoId(null);
    }
  };

  // Helpers para editar campos en vivo sin volver a llamar a la IA
  const actualizarSeccion = (seccion: string, campo: string, valor: any) => {
    setMve((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        [seccion]: {
          ...(prev[seccion] || {}),
          [campo]: valor,
        },
      };
    });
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
      String(item.numero_factura || '').toLowerCase().includes(q) ||
      String(item.proveedor_razon_social || '').toLowerCase().includes(q) ||
      String(item.importador_rfc || '').toLowerCase().includes(q) ||
      String(item.incoterm || '').toLowerCase().includes(q) ||
      carpetaItem.toLowerCase().includes(q)
    );
  });

  // Cálculos en tiempo real basados en el estado editable
  const dg = mve?.datos_generales || {};
  const pp = mve?.precio_pago || {};
  const inc = mve?.incrementables || {};
  const dec = mve?.decrementables || {};

  const montoFactura = num(pp.monto_factura);
  const totalIncrementables =
    num(inc.flete_internacional) +
    num(inc.seguro) +
    num(inc.embalajes_envases) +
    num(inc.carga_descarga_manejo) +
    num(inc.comisiones_corretaje) +
    num(inc.regalias_licencias) +
    num(inc.otros_incrementables);

  const totalDecrementables =
    num(dec.flete_posterior_mexico) +
    num(dec.seguro_posterior_mexico) +
    num(dec.gastos_instalacion_armado) +
    num(dec.contribuciones_incluidas) +
    num(dec.otros_decrementables);

  const tcActual = num(dg.tipo_cambio) || 1;
  const valorAduanaMoneda = Math.max(0, montoFactura + totalIncrementables - totalDecrementables);
  const valorAduanaMxn = valorAduanaMoneda * tcActual;
  const moneda = dg.moneda || 'USD';

  const alertas: any[] = Array.isArray(mve?.alertas_validacion) ? mve.alertas_validacion : [];
  const checklist: any[] = Array.isArray(mve?.edocument_checklist) ? mve.edocument_checklist : [];

  return (
    <div className="space-y-8">
      {/* TARJETA DE CARGA PARA PRE-LLENADO */}
      <section className="no-print rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-6">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold uppercase tracking-wider mb-2">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Valoración Aduanera · Regla 1.5.1 RGCE (VUCEM)
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Asistente Pre-llenador de Manifestación de Valor Electrónica (MVE)
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Sube tu factura comercial (PDF, Excel o imagen) y opcionalmente la guía/factura de flete para pre-llenar los campos de VUCEM, calcular Art. 65/66 LA y validar consistencia con tu Incoterm.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAbrirManual}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer shrink-0"
            title="Abrir hoja editable sin consumir consultas"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Captura manual (0 tokens)</span>
          </button>
        </div>

        <form onSubmit={handleGenerarMVE} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* FACTURA COMERCIAL OBLIGATORIA */}
            <div className="rounded-xl border-2 border-dashed border-emerald-200 bg-emerald-50/30 p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-emerald-100 text-emerald-700">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">Factura Comercial / COVE *</p>
                    <p className="text-[11px] text-slate-500">PDF, Excel (.xlsx/.xls/.csv) o imagen (máx. 4 MB)</p>
                  </div>
                </div>
                {archivoFactura && (
                  <button
                    type="button"
                    onClick={() => {
                      setArchivoFactura(null);
                      if (facturaInputRef.current) facturaInputRef.current.value = '';
                    }}
                    className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <input
                ref={facturaInputRef}
                type="file"
                accept={ACCEPT_EXCEL_PDF_IMG}
                onChange={(e) => setArchivoFactura(e.target.files?.[0] || null)}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => facturaInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 transition-colors cursor-pointer truncate"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {archivoFactura ? archivoFactura.name : 'Seleccionar Factura (PDF / Excel / Imagen)'}
                </span>
              </button>
            </div>

            {/* DOCUMENTO DE TRANSPORTE / FLETE OPCIONAL */}
            <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-slate-200/80 text-slate-700">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">Guía / BL / Factura de Flete (Opcional)</p>
                    <p className="text-[11px] text-slate-500">PDF, Excel (.xlsx/.xls/.csv) o imagen · Extrae flete Art. 65 LA</p>
                  </div>
                </div>
                {archivoTransporte && (
                  <button
                    type="button"
                    onClick={() => {
                      setArchivoTransporte(null);
                      if (transporteInputRef.current) transporteInputRef.current.value = '';
                    }}
                    className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <input
                ref={transporteInputRef}
                type="file"
                accept={ACCEPT_EXCEL_PDF_IMG}
                onChange={(e) => setArchivoTransporte(e.target.files?.[0] || null)}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => transporteInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 transition-colors cursor-pointer truncate"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {archivoTransporte ? archivoTransporte.name : 'Adjuntar Guía / BL / Flete (PDF / Excel)'}
                </span>
              </button>
            </div>
          </div>

          {/* NOTAS ADICIONALES OPCIONALES */}
          <div>
            <input
              type="text"
              value={notasUsuario}
              onChange={(e) => setNotasUsuario(e.target.value)}
              placeholder="Notas opcionales: Ej. Pagado por transferencia el 15/11/2026, sin vinculación, flete terrestre $850 USD..."
              className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-4 py-2.5 text-xs text-slate-800 placeholder-slate-400 outline-none"
            />
          </div>

          {limiteAlcanzado && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Has utilizado tus <strong>{limiteConsultas}</strong> consultas disponibles. Puedes seguir usando la <strong>Captura manual (0 tokens)</strong>.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <Folder className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                list="carpetas-mve-sugeridas"
                value={carpetaNueva}
                onChange={(e) => setCarpetaNueva(e.target.value)}
                maxLength={60}
                placeholder="Carpeta / Cliente / Operación (opcional)"
                className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 outline-none"
              />
              <datalist id="carpetas-mve-sugeridas">
                {carpetasDisponibles.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <button
              type="submit"
              disabled={cargando || !archivoFactura || limiteAlcanzado}
              className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm text-white bg-[#1E3A8A] hover:bg-blue-800 disabled:opacity-50 transition-all shadow-md shadow-blue-900/15 cursor-pointer shrink-0"
            >
              {cargando ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Extrayendo datos MVE...</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Pre-llenar Hoja MVE</span>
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

      {/* HOJA DE TRABAJO MVE EDITABLE Y LISTA PARA IMPRIMIR */}
      {mve && (
        <section className="print-sheet rounded-2xl bg-white text-slate-900 p-6 sm:p-8 shadow-md border border-slate-200 space-y-6">
          {/* ENCABEZADO MVE */}
          <div className="print-avoid-break rounded-xl bg-[#1E3A8A] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-bold tracking-tight">
                Hoja de Trabajo — Manifestación de Valor Electrónica (MVE)
              </h2>
              <p className="text-[11px] uppercase tracking-widest text-blue-200">
                GUÍA DE CAPTURA VUCEM & VALORACIÓN ADUANERA (ART. 59 FR. III, 64–66 LA)
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-blue-100 font-mono">
                <span><strong>Factura:</strong> {dg.numero_factura || 'Por capturar'}</span>
                <span><strong>Incoterm:</strong> {dg.incoterm || '-'}</span>
                <span><strong>Moneda:</strong> {moneda}</span>
                {mve.carpeta && (
                  <span className="font-sans"><strong>Carpeta:</strong> {mve.carpeta}</span>
                )}
              </div>
            </div>
            <div className="sm:text-right shrink-0">
              <div className="text-[10px] uppercase tracking-widest text-blue-200">
                VALOR EN ADUANA ESTIMADO (MXN)
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold font-mono">
                ${formatMoney(valorAduanaMxn)}
              </div>
              <div className="text-[11px] font-mono text-blue-200">
                ${formatMoney(valorAduanaMoneda)} {moneda} × TC {tcActual}
              </div>
            </div>
          </div>

          {/* BARRA DE EDICIÓN Y GUARDADO EN HISTORIAL (0 TOKENS) */}
          <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-blue-50 border border-blue-200 rounded-xl px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-[11px] text-blue-900">
              <Edit3 className="w-3.5 h-3.5 shrink-0 text-blue-700" />
              <span>
                <strong>Modo editable activo:</strong> Corrige cualquier casilla y guarda en tu historial con <strong>0 tokens</strong>.
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {mensajeGuardado && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-lg">
                  <Check className="w-3.5 h-3.5" />
                  {mensajeGuardado}
                </span>
              )}
              <button
                type="button"
                disabled={guardandoMve}
                onClick={handleGuardarEnHistorial}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors shadow-xs cursor-pointer whitespace-nowrap"
              >
                {guardandoMve ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Guardando...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>{mve.id ? 'Guardar cambios' : 'Guardar en historial'}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* BLOQUE 1: DATOS GENERALES Y OPERACIÓN */}
          <div className="print-avoid-break rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-2">
              1. Datos Generales para VUCEM
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Importador (Razón Social)</label>
                <input
                  type="text"
                  value={dg.importador_razon_social || ''}
                  onChange={(e) => actualizarSeccion('datos_generales', 'importador_razon_social', e.target.value)}
                  placeholder="Razón social del importador"
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">RFC Importador</label>
                <input
                  type="text"
                  value={dg.importador_rfc || ''}
                  onChange={(e) => actualizarSeccion('datos_generales', 'importador_rfc', e.target.value.toUpperCase())}
                  placeholder="RFC"
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 text-xs font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Referencia COVE</label>
                <input
                  type="text"
                  value={dg.cove_referencia || ''}
                  onChange={(e) => actualizarSeccion('datos_generales', 'cove_referencia', e.target.value.toUpperCase())}
                  placeholder="COVE..."
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 text-xs font-mono outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Proveedor / Vendedor</label>
                <input
                  type="text"
                  value={dg.proveedor_razon_social || ''}
                  onChange={(e) => actualizarSeccion('datos_generales', 'proveedor_razon_social', e.target.value)}
                  placeholder="Nombre del proveedor extranjero"
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Tax ID / País Proveedor</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={dg.proveedor_tax_id || ''}
                    onChange={(e) => actualizarSeccion('datos_generales', 'proveedor_tax_id', e.target.value)}
                    placeholder="Tax ID"
                    className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2 py-1.5 text-xs font-mono outline-none"
                  />
                  <input
                    type="text"
                    value={dg.proveedor_pais || ''}
                    onChange={(e) => actualizarSeccion('datos_generales', 'proveedor_pais', e.target.value)}
                    placeholder="País"
                    className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2 py-1.5 text-xs outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Factura & Fecha</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={dg.numero_factura || ''}
                    onChange={(e) => actualizarSeccion('datos_generales', 'numero_factura', e.target.value)}
                    placeholder="Núm. factura"
                    className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2 py-1.5 text-xs font-mono outline-none"
                  />
                  <input
                    type="text"
                    value={dg.fecha_factura || ''}
                    onChange={(e) => actualizarSeccion('datos_generales', 'fecha_factura', e.target.value)}
                    placeholder="DD/MM/AAAA"
                    className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2 py-1.5 text-xs font-mono outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Incoterm / Moneda</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={dg.incoterm || ''}
                    onChange={(e) => actualizarSeccion('datos_generales', 'incoterm', e.target.value.toUpperCase())}
                    placeholder="FOB / CIF / DAP"
                    className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2 py-1.5 text-xs font-bold outline-none"
                  />
                  <input
                    type="text"
                    value={dg.moneda || 'USD'}
                    onChange={(e) => actualizarSeccion('datos_generales', 'moneda', e.target.value.toUpperCase())}
                    placeholder="USD"
                    className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2 py-1.5 text-xs font-mono font-bold outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Tipo de Cambio DOF</label>
                <input
                  type="number"
                  step="0.0001"
                  value={dg.tipo_cambio ?? ''}
                  onChange={(e) => actualizarSeccion('datos_generales', 'tipo_cambio', e.target.value)}
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 text-xs font-mono font-bold outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Método de Valoración</label>
                <select
                  value={dg.metodo_valoracion || 'Valor de Transacción (Art. 64 LA)'}
                  onChange={(e) => actualizarSeccion('datos_generales', 'metodo_valoracion', e.target.value)}
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2 py-1.5 text-xs outline-none"
                >
                  <option value="Valor de Transacción (Art. 64 LA)">1. Valor de Transacción (Art. 64 LA)</option>
                  <option value="Mercancías Idénticas (Art. 72 LA)">2. Mercancías Idénticas (Art. 72 LA)</option>
                  <option value="Mercancías Similares (Art. 73 LA)">3. Mercancías Similares (Art. 73 LA)</option>
                  <option value="Precio Unitario de Venta (Art. 74 LA)">4. Precio Unitario de Venta (Art. 74 LA)</option>
                  <option value="Valor Reconstruido (Art. 77 LA)">5. Valor Reconstruido (Art. 77 LA)</option>
                  <option value="Último Recurso (Art. 78 LA)">6. Último Recurso (Art. 78 LA)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-slate-100 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(dg.existe_vinculacion)}
                  onChange={(e) => actualizarSeccion('datos_generales', 'existe_vinculacion', e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Existe vinculación con el proveedor (Art. 68 LA)</span>
              </label>

              {dg.existe_vinculacion && (
                <label className="inline-flex items-center gap-2 font-semibold text-amber-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(dg.vinculacion_influyo_precio)}
                    onChange={(e) => actualizarSeccion('datos_generales', 'vinculacion_influyo_precio', e.target.checked)}
                    className="rounded border-amber-400 text-amber-600"
                  />
                  <span>La vinculación influyó en el precio</span>
                </label>
              )}
            </div>
          </div>

          {/* BLOQUE 2: PRECIO PAGADO / POR PAGAR */}
          <div className="print-avoid-break rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-2">
              2. Precio Pagado o Por Pagar
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Condición de Pago</label>
                <select
                  value={pp.tipo_pago || 'Precio Pagado'}
                  onChange={(e) => actualizarSeccion('precio_pago', 'tipo_pago', e.target.value)}
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2 py-1.5 text-xs outline-none"
                >
                  <option value="Precio Pagado">Precio Pagado</option>
                  <option value="Precio Por Pagar">Precio Por Pagar</option>
                  <option value="No aplica (Consignación / Sin enajenación)">
                    No aplica (Consignación / Sin enajenación)
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Forma de Pago</label>
                <input
                  type="text"
                  value={pp.forma_pago || ''}
                  onChange={(e) => actualizarSeccion('precio_pago', 'forma_pago', e.target.value)}
                  placeholder="Transferencia Electrónica"
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Fecha Pago / Vencimiento</label>
                <input
                  type="text"
                  value={pp.fecha_pago_o_vencimiento || ''}
                  onChange={(e) => actualizarSeccion('precio_pago', 'fecha_pago_o_vencimiento', e.target.value)}
                  placeholder="DD/MM/AAAA"
                  className="w-full rounded-lg bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 text-xs font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-blue-700 uppercase mb-1">Monto Factura ({moneda})</label>
                <input
                  type="number"
                  step="0.01"
                  value={pp.monto_factura ?? 0}
                  onChange={(e) => actualizarSeccion('precio_pago', 'monto_factura', e.target.value)}
                  className="w-full rounded-lg bg-blue-50/70 border border-blue-300 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 text-xs font-mono font-extrabold text-blue-950 outline-none"
                />
              </div>
            </div>
          </div>

          {/* BLOQUE 3: INCREMENTABLES (ART. 65) Y DECREMENTABLES (ART. 66) */}
          <div className="print-avoid-break grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* INCREMENTABLES */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/25 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-emerald-200/70 pb-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                  3. Incrementables (+ Art. 65 LA)
                </h3>
                <span className="text-xs font-mono font-extrabold text-emerald-800">
                  +${formatMoney(totalIncrementables)} {moneda}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                {[
                  { key: 'flete_internacional', label: 'Flete Internacional' },
                  { key: 'seguro', label: 'Seguro de Transporte' },
                  { key: 'embalajes_envases', label: 'Embalajes / Envases' },
                  { key: 'carga_descarga_manejo', label: 'Carga / Descarga / Manejo' },
                  { key: 'comisiones_corretaje', label: 'Comisiones / Corretaje' },
                  { key: 'regalias_licencias', label: 'Regalías / Licencias' },
                  { key: 'otros_incrementables', label: 'Otros Incrementables' },
                ].map((item) => (
                  <div key={item.key}>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">{item.label}</label>
                    <input
                      type="number"
                      step="0.01"
                      value={inc[item.key] ?? 0}
                      onChange={(e) => actualizarSeccion('incrementables', item.key, e.target.value)}
                      className="w-full rounded-lg bg-white border border-slate-200 focus:border-emerald-600 px-2.5 py-1.5 text-xs font-mono font-bold outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* DECREMENTABLES */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/25 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-amber-200/70 pb-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
                  4. Decrementables (- Art. 66 LA)
                </h3>
                <span className="text-xs font-mono font-extrabold text-amber-800">
                  -${formatMoney(totalDecrementables)} {moneda}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                {[
                  { key: 'flete_posterior_mexico', label: 'Flete Posterior en México' },
                  { key: 'seguro_posterior_mexico', label: 'Seguro Posterior en México' },
                  { key: 'gastos_instalacion_armado', label: 'Instalación / Armado / Mant.' },
                  { key: 'contribuciones_incluidas', label: 'Contribuciones en Factura' },
                  { key: 'otros_decrementables', label: 'Otros Decrementables' },
                ].map((item) => (
                  <div key={item.key}>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">{item.label}</label>
                    <input
                      type="number"
                      step="0.01"
                      value={dec[item.key] ?? 0}
                      onChange={(e) => actualizarSeccion('decrementables', item.key, e.target.value)}
                      className="w-full rounded-lg bg-white border border-slate-200 focus:border-amber-600 px-2.5 py-1.5 text-xs font-mono font-bold outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RESUMEN DE VALOR EN ADUANA */}
          <div className="print-avoid-break rounded-xl bg-blue-50/70 border border-blue-200 p-4">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-blue-900 mb-3">
              <Calculator className="w-4 h-4 text-blue-700" />
              Resumen de Determinación del Valor en Aduana (Art. 64 LA)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
              <div className="rounded-lg bg-white border border-blue-100 p-2.5">
                <div className="text-[10px] font-bold text-slate-500 uppercase">Precio Factura</div>
                <div className="text-xs font-mono font-extrabold text-slate-900 mt-0.5">
                  ${formatMoney(montoFactura)}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-emerald-200 p-2.5">
                <div className="text-[10px] font-bold text-emerald-700 uppercase">+ Incrementables</div>
                <div className="text-xs font-mono font-extrabold text-emerald-800 mt-0.5">
                  ${formatMoney(totalIncrementables)}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-amber-200 p-2.5">
                <div className="text-[10px] font-bold text-amber-700 uppercase">- Decrementables</div>
                <div className="text-xs font-mono font-extrabold text-amber-800 mt-0.5">
                  ${formatMoney(totalDecrementables)}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-blue-200 p-2.5">
                <div className="text-[10px] font-bold text-blue-700 uppercase">VA ({moneda})</div>
                <div className="text-xs font-mono font-extrabold text-blue-900 mt-0.5">
                  ${formatMoney(valorAduanaMoneda)}
                </div>
              </div>
              <div className="rounded-lg bg-blue-900 text-white p-2.5 col-span-2 sm:col-span-1">
                <div className="text-[10px] font-bold text-blue-200 uppercase">VA Base (MXN)</div>
                <div className="text-xs font-mono font-extrabold mt-0.5">
                  ${formatMoney(valorAduanaMxn)}
                </div>
              </div>
            </div>
          </div>

          {/* ALERTAS DE VALIDACIÓN ANTES DE VUCEM */}
          {alertas.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                Validaciones Preventivas antes de Transmitir en VUCEM
              </h3>
              {alertas.map((a, idx) => {
                const sev = String(a.severidad || '').toLowerCase();
                const esCritico = sev.includes('crit');
                const esOk = sev === 'ok';
                const estilos = esCritico
                  ? 'bg-rose-50 border-rose-200 border-l-rose-600 text-rose-950'
                  : esOk
                    ? 'bg-emerald-50/70 border-emerald-200 border-l-emerald-600 text-emerald-950'
                    : 'bg-amber-50 border-amber-200 border-l-amber-500 text-amber-950';
                return (
                  <div key={idx} className={`print-avoid-break rounded-xl border border-l-4 p-3.5 space-y-1 ${estilos}`}>
                    <div className="flex items-center gap-1.5 text-xs font-extrabold">
                      {esCritico ? (
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      ) : esOk ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      )}
                      <span>{a.titulo}</span>
                    </div>
                    <p className="text-xs opacity-90">{a.detalle}</p>
                    {a.fundamento && (
                      <p className="text-[10px] font-semibold opacity-75">Fundamento: {a.fundamento}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* CHECKLIST DE E-DOCUMENTS PARA VUCEM */}
          {checklist.length > 0 && (
            <div className="print-avoid-break rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-blue-600" />
                Checklist de Anexos / e-Documents para VUCEM (Regla 1.5.1 RGCE)
              </h3>
              <div className="divide-y divide-slate-200/70">
                {checklist.map((item: any, idx: number) => {
                  const est = String(item.estado || '').toLowerCase();
                  const badge = est.includes('adjunt')
                    ? 'bg-emerald-100 text-emerald-800'
                    : est.includes('pend')
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-200 text-slate-700';
                  return (
                    <div key={idx} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-bold text-slate-900">
                          {item.documento}{' '}
                          {item.obligatorio && (
                            <span className="text-[10px] font-semibold text-blue-700">(Obligatorio)</span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600">{item.nota}</p>
                      </div>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 w-fit ${badge}`}>
                        {item.estado}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="no-print flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={guardandoMve}
              onClick={handleGuardarEnHistorial}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{mve.id ? 'Guardar cambios (0 tokens)' : 'Guardar en historial (0 tokens)'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-cyan-400" />
              <span>Descargar / Imprimir Hoja MVE en PDF</span>
            </button>
          </div>
        </section>
      )}

      {/* HISTORIAL DE MVE CON BUSCADOR Y CARPETAS */}
      <section className="no-print rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-extrabold text-slate-900">Mi Historial de MVE (VUCEM)</h2>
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
              placeholder="Buscar factura, proveedor, RFC o carpeta..."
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
            Aún no tienes hojas MVE guardadas. Puedes pre-llenar con factura o crear una manual y guardarla aquí con 0 tokens.
          </p>
        ) : historialFiltrado.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">No se encontraron registros MVE con ese filtro.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {historialFiltrado.map((item) => (
              <div
                key={item.id}
                onClick={() => {
                  if (editandoCarpetaId === item.id) return;
                  if (item.datos_mve) {
                    setMve({
                      ...item.datos_mve,
                      id: item.id,
                      carpeta: item.carpeta || null,
                    });
                    setMensajeGuardado(null);
                  }
                }}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 px-3 rounded-xl transition-colors cursor-pointer"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-extrabold text-emerald-700">
                      {item.numero_factura || 'Sin factura'}
                    </span>
                    {item.incoterm && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                        {item.incoterm} · {item.moneda || 'USD'}
                      </span>
                    )}
                    {item.carpeta && editandoCarpetaId !== item.id && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                        <Folder className="w-3 h-3" />
                        {item.carpeta}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 truncate">
                    {item.proveedor_razon_social || item.archivo_factura || 'Hoja MVE guardada'}
                    {item.importador_rfc ? ` · ${item.importador_rfc}` : ''}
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
                        list="carpetas-mve-sugeridas"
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
                      ${formatMoney(Number(item.valor_aduana_mxn || 0))} MXN
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {new Date(item.updated_at || item.created_at).toLocaleDateString('es-MX', {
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