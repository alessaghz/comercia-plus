'use client';

import React, { useState, useEffect } from 'react';
import {
  FolderOpen,
  Plus,
  Upload,
  FileText,
  Download,
  Trash2,
  CheckCircle2,
  Clock,
  Search,
  X,
  Loader2,
  AlertTriangle,
  Folder,
  ShieldCheck,
  FileSearch,
  FileSpreadsheet,
  ExternalLink,
  ClipboardList,
  Ban,
  RotateCcw
} from 'lucide-react';

interface ExpedienteElectronicoProps {
  accessToken: string;
}

const CATALOGO_DOCS_ART_59 = [
  {
    key: 'pedimento',
    titulo: 'Pedimento Validado y Pagado',
    descripcion: 'Ejemplar oficial con código de barras, acuse de validación y pago bancario (Art. 59 LA).',
  },
  {
    key: 'factura_cove',
    titulo: 'Factura Comercial / Acuse de Valor (COVE)',
    descripcion: 'Factura del proveedor extranjero y acuse XML/PDF del COVE transmitido en VUCEM.',
  },
  {
    key: 'transporte',
    titulo: 'Documento de Transporte (BL / Guía / Carta Porte)',
    descripcion: 'Conocimiento de embarque marítimo, guía aérea (AWB) o carta porte terrestre.',
  },
  {
    key: 'mve',
    titulo: 'Manifestación de Valor Electrónica (MVE)',
    descripcion: 'Acuse de transmisión en VUCEM y hoja de cálculo de valoración (Art. 59 fr. III LA).',
  },
  {
    key: 'origen',
    titulo: 'Certificado / Certificación de Origen',
    descripcion: 'Soporte para trato arancelario preferencial (T-MEC, TLCUEM u otro tratado) si aplica.',
  },
  {
    key: 'noms_rrnas',
    titulo: 'Cumplimiento de NOMs / Permisos / RRNAs',
    descripcion: 'Certificados NOM, cartas de no comercialización (en su caso) o permisos previos.',
  },
  {
    key: 'comprobante_pago',
    titulo: 'Comprobante de Pago / Transferencia',
    descripcion: 'Evidencia bancaria del pago al proveedor extranjero para acreditar precio pagado.',
  },
];

export default function ExpedienteElectronico({ accessToken }: ExpedienteElectronicoProps) {
  const [expedientes, setExpedientes] = useState<any[]>([]);
  const [vinculados, setVinculados] = useState<{
    clasificaciones: any[];
    auditorias: any[];
    mves: any[];
  }>({ clasificaciones: [], auditorias: [], mves: [] });
  const [carpetasSugeridas, setCarpetasSugeridas] = useState<string[]>([]);

  const [cargandoLista, setCargandoLista] = useState(true);
  const [expedienteActivoId, setExpedienteActivoId] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  // Formulario nuevo expediente
  const [mostrarFormNuevo, setMostrarFormNuevo] = useState(false);
  const [nombreOperacion, setNombreOperacion] = useState('');
  const [numeroPedimento, setNumeroPedimento] = useState('');
  const [carpetaNuevo, setCarpetaNuevo] = useState('');
  const [proveedorNuevo, setProveedorNuevo] = useState('');
  const [tipoOperacion, setTipoOperacion] = useState<'Importación' | 'Exportación'>('Importación');
  const [notasNuevo, setNotasNuevo] = useState('');
  const [creandoExp, setCreandoExp] = useState(false);

  // Estados por documento (subida / descarga / acción)
  const [procesandoDocKey, setProcesandoDocKey] = useState<string | null>(null);
  const [eliminandoExp, setEliminandoExp] = useState(false);

  useEffect(() => {
    if (accessToken) {
      cargarExpedientes();
    }
  }, [accessToken]);

  const mostrarAvisoOk = (texto: string) => {
    setMensajeOk(texto);
    setTimeout(() => setMensajeOk(null), 3500);
  };

  const cargarExpedientes = async (seleccionarId?: string) => {
    setCargandoLista(true);
    setError(null);
    try {
      const res = await fetch('/api/expedientes', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los expedientes.');

      const lista = Array.isArray(data.expedientes) ? data.expedientes : [];
      setExpedientes(lista);
      setVinculados(
        data.vinculados || { clasificaciones: [], auditorias: [], mves: [] }
      );
      setCarpetasSugeridas(Array.isArray(data.carpetas_sugeridas) ? data.carpetas_sugeridas : []);

      if (seleccionarId) {
        setExpedienteActivoId(seleccionarId);
      } else if (lista.length > 0 && !lista.some((e: any) => e.id === expedienteActivoId)) {
        setExpedienteActivoId(lista[0].id);
      } else if (lista.length === 0) {
        setExpedienteActivoId(null);
      }
    } catch (err: any) {
      setError(err.message || 'Error al cargar expedientes.');
    } finally {
      setCargandoLista(false);
    }
  };

  const calcularProgreso = (exp: any) => {
    const docs: any[] = Array.isArray(exp?.documentos) ? exp.documentos : [];
    const mapa = new Map(docs.map((d) => [d.tipo_documento, d]));
    let completos = 0;
    const total = CATALOGO_DOCS_ART_59.length;

    for (const item of CATALOGO_DOCS_ART_59) {
      const d = mapa.get(item.key);
      if (d && (d.estado === 'cargado' || d.estado === 'no_aplica')) {
        completos++;
      }
    }

    const porcentaje = Math.round((completos / total) * 100);
    return { completos, total, porcentaje };
  };

  const formatTamano = (bytes?: number | null) => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleCrearExpediente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreOperacion.trim()) {
      setError('Escribe un nombre o referencia para la operación.');
      return;
    }

    setCreandoExp(true);
    setError(null);
    try {
      const res = await fetch('/api/expedientes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          nombre_operacion: nombreOperacion.trim(),
          numero_pedimento: numeroPedimento.trim(),
          carpeta: carpetaNuevo.trim(),
          proveedor: proveedorNuevo.trim(),
          tipo_operacion: tipoOperacion,
          notas: notasNuevo.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo crear el expediente.');

      setNombreOperacion('');
      setNumeroPedimento('');
      setCarpetaNuevo('');
      setProveedorNuevo('');
      setNotasNuevo('');
      setMostrarFormNuevo(false);
      mostrarAvisoOk('Expediente creado con checklist Art. 59 LA.');
      await cargarExpedientes(data.expediente?.id);
    } catch (err: any) {
      setError(err.message || 'Error al crear el expediente.');
    } finally {
      setCreandoExp(false);
    }
  };

  const actualizarDocEnEstado = (expedienteId: string, docActualizado: any) => {
    setExpedientes((prev) =>
      prev.map((exp) => {
        if (exp.id !== expedienteId) return exp;
        const docsActuales: any[] = Array.isArray(exp.documentos) ? exp.documentos : [];
        const existe = docsActuales.some((d) => d.tipo_documento === docActualizado.tipo_documento);
        const nuevosDocs = existe
          ? docsActuales.map((d) =>
              d.tipo_documento === docActualizado.tipo_documento ? docActualizado : d
            )
          : [...docsActuales, docActualizado];
        return { ...exp, documentos: nuevosDocs, updated_at: new Date().toISOString() };
      })
    );
  };

  const handleSubirArchivo = async (expedienteId: string, tipoDocumento: string, file?: File | null) => {
    if (!file) return;
    if (file.size > 4.2 * 1024 * 1024) {
      setError('El archivo supera 4.2 MB. Comprime el PDF antes de subirlo.');
      return;
    }

    setProcesandoDocKey(tipoDocumento);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('expediente_id', expedienteId);
      formData.append('tipo_documento', tipoDocumento);
      formData.append('archivo', file);

      const res = await fetch('/api/expedientes', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo subir el archivo.');

      if (data.documento) {
        actualizarDocEnEstado(expedienteId, data.documento);
      }
      mostrarAvisoOk(`Archivo "${file.name}" guardado en Supabase Storage.`);
    } catch (err: any) {
      setError(err.message || 'Error al subir el documento.');
    } finally {
      setProcesandoDocKey(null);
    }
  };

  const handleCambiarEstadoDoc = async (
    expedienteId: string,
    tipoDocumento: string,
    nuevoEstado: 'no_aplica' | 'pendiente'
  ) => {
    setProcesandoDocKey(tipoDocumento);
    setError(null);
    try {
      const res = await fetch('/api/expedientes', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          tipo: 'documento',
          expediente_id: expedienteId,
          tipo_documento: tipoDocumento,
          estado: nuevoEstado,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el estado.');

      if (data.documento) {
        actualizarDocEnEstado(expedienteId, data.documento);
      }
    } catch (err: any) {
      setError(err.message || 'Error al actualizar el documento.');
    } finally {
      setProcesandoDocKey(null);
    }
  };

  const handleDescargarDoc = async (docId: string, tipoDocumento: string) => {
    setProcesandoDocKey(tipoDocumento);
    setError(null);
    try {
      const res = await fetch(`/api/expedientes?action=download&docId=${encodeURIComponent(docId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'No se pudo abrir el archivo.');
      }
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      setError(err.message || 'Error al generar enlace de descarga.');
    } finally {
      setProcesandoDocKey(null);
    }
  };

  const handleEliminarArchivo = async (expedienteId: string, docId: string, tipoDocumento: string) => {
    if (!window.confirm('¿Eliminar este archivo del expediente y liberar el espacio en Storage?')) return;
    setProcesandoDocKey(tipoDocumento);
    setError(null);
    try {
      const res = await fetch(`/api/expedientes?docId=${encodeURIComponent(docId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar el archivo.');

      if (data.documento) {
        actualizarDocEnEstado(expedienteId, data.documento);
      }
      mostrarAvisoOk('Archivo eliminado.');
    } catch (err: any) {
      setError(err.message || 'Error al eliminar archivo.');
    } finally {
      setProcesandoDocKey(null);
    }
  };

  const handleEliminarExpediente = async (expedienteId: string) => {
    if (!window.confirm('¿Eliminar este expediente completo y todos sus archivos guardados? Esta acción no se puede deshacer.')) {
      return;
    }
    setEliminandoExp(true);
    setError(null);
    try {
      const res = await fetch(`/api/expedientes?expedienteId=${encodeURIComponent(expedienteId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar el expediente.');

      mostrarAvisoOk('Expediente eliminado correctamente.');
      await cargarExpedientes();
    } catch (err: any) {
      setError(err.message || 'Error al eliminar expediente.');
    } finally {
      setEliminandoExp(false);
    }
  };

  const expedientesFiltrados = expedientes.filter((exp) => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return true;
    return (
      String(exp.nombre_operacion || '').toLowerCase().includes(q) ||
      String(exp.numero_pedimento || '').toLowerCase().includes(q) ||
      String(exp.proveedor || '').toLowerCase().includes(q) ||
      String(exp.carpeta || '').toLowerCase().includes(q)
    );
  });

  const expedienteActivo = expedientes.find((e) => e.id === expedienteActivoId) || null;
  const progresoActivo = expedienteActivo ? calcularProgreso(expedienteActivo) : null;

  // Cruce automático de dictámenes, pre-glosas y MVE que compartan la misma carpeta
  const carpetaActivaNorm = (expedienteActivo?.carpeta || '').trim().toLowerCase();
  const clasifVinculadas = carpetaActivaNorm
    ? vinculados.clasificaciones.filter((c) => (c.carpeta || '').trim().toLowerCase() === carpetaActivaNorm)
    : [];
  const auditVinculadas = carpetaActivaNorm
    ? vinculados.auditorias.filter((a) => (a.carpeta || '').trim().toLowerCase() === carpetaActivaNorm)
    : [];
  const mvesVinculadas = carpetaActivaNorm
    ? vinculados.mves.filter((m) => (m.carpeta || '').trim().toLowerCase() === carpetaActivaNorm)
    : [];
  const totalVinculados = clasifVinculadas.length + auditVinculadas.length + mvesVinculadas.length;

  return (
    <div className="space-y-6">
      {/* ENCABEZADO Y CREACIÓN DE EXPEDIENTE */}
      <section className="no-print rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 text-[11px] font-bold uppercase tracking-wider mb-2">
              <FolderOpen className="w-3.5 h-3.5" />
              Expediente Electrónico · Art. 59 Ley Aduanera (0 tokens)
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Control Documental de Operaciones de Comercio Exterior
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Resguarda los 7 soportes obligatorios del Art. 59 LA en almacenamiento privado, mide el porcentaje de cumplimiento y enlaza automáticamente tus dictámenes, auditorías y hojas MVE por carpeta.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setMostrarFormNuevo((prev) => !prev)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1E3A8A] hover:bg-blue-800 text-white text-xs font-semibold transition-colors shadow-sm cursor-pointer shrink-0"
          >
            {mostrarFormNuevo ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{mostrarFormNuevo ? 'Cancelar' : 'Nuevo Expediente'}</span>
          </button>
        </div>

        {/* FORMULARIO CREAR NUEVO EXPEDIENTE */}
        {mostrarFormNuevo && (
          <form
            onSubmit={handleCrearExpediente}
            className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-5 space-y-4"
          >
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              Crear Nueva Operación / Expediente
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Nombre / Referencia de Operación *
                </label>
                <input
                  type="text"
                  required
                  value={nombreOperacion}
                  onChange={(e) => setNombreOperacion(e.target.value)}
                  placeholder="Ej. Imp. Tela Algodón Nov 2026"
                  className="w-full rounded-lg bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Número de Pedimento (Opcional)
                </label>
                <input
                  type="text"
                  value={numeroPedimento}
                  onChange={(e) => setNumeroPedimento(e.target.value)}
                  placeholder="Ej. 26 24 3880 6003267"
                  className="w-full rounded-lg bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 text-xs font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Carpeta Vinculada (Opcional)
                </label>
                <input
                  type="text"
                  list="carpetas-expediente-sugeridas"
                  value={carpetaNuevo}
                  onChange={(e) => setCarpetaNuevo(e.target.value)}
                  placeholder="Ej. Calzado Q4 (enlaza módulos)"
                  className="w-full rounded-lg bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 text-xs outline-none"
                />
                <datalist id="carpetas-expediente-sugeridas">
                  {carpetasSugeridas.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Proveedor / Cliente
                </label>
                <input
                  type="text"
                  value={proveedorNuevo}
                  onChange={(e) => setProveedorNuevo(e.target.value)}
                  placeholder="Ej. Pacific Industrial Supply Co."
                  className="w-full rounded-lg bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Tipo de Operación
                </label>
                <select
                  value={tipoOperacion}
                  onChange={(e) => setTipoOperacion(e.target.value as 'Importación' | 'Exportación')}
                  className="w-full rounded-lg bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 text-xs outline-none"
                >
                  <option value="Importación">Importación</option>
                  <option value="Exportación">Exportación</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Notas / Aduana
                </label>
                <input
                  type="text"
                  value={notasNuevo}
                  onChange={(e) => setNotasNuevo(e.target.value)}
                  placeholder="Ej. Aduana Nuevo Laredo / Manzanillo"
                  className="w-full rounded-lg bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 text-xs outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creandoExp}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {creandoExp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{creandoExp ? 'Creando...' : 'Crear Expediente'}</span>
              </button>
            </div>
          </form>
        )}

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-800 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {mensajeOk && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-800 flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{mensajeOk}</span>
          </div>
        )}
      </section>

      {/* CUERPO PRINCIPAL: LISTA DE EXPEDIENTES + DETALLE ACTIVO */}
      {cargandoLista ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
          <p className="text-xs font-semibold">Cargando expedientes electrónicos...</p>
        </div>
      ) : expedientes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
          <div className="mx-auto w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <FolderOpen className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-extrabold text-slate-900">Aún no tienes expedientes creados</h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Crea tu primer expediente de operación para llevar el checklist oficial del Art. 59 LA y subir tus PDFs/XML de forma privada.
          </p>
          <button
            type="button"
            onClick={() => setMostrarFormNuevo(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E3A8A] hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Crear mi primer expediente</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* COLUMNA IZQUIERDA: LISTA DE EXPEDIENTES */}
          <aside className="no-print lg:col-span-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm space-y-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar operación, pedimento..."
                className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 pl-8 pr-7 py-1.5 text-xs outline-none"
              />
              {busqueda && (
                <button
                  type="button"
                  onClick={() => setBusqueda('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {expedientesFiltrados.map((exp) => {
                const prog = calcularProgreso(exp);
                const activo = exp.id === expedienteActivoId;
                return (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => setExpedienteActivoId(exp.id)}
                    className={`w-full text-left rounded-xl border p-3 transition-all cursor-pointer space-y-2 ${
                      activo
                        ? 'bg-blue-50/80 border-blue-400 shadow-2xs'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 truncate">
                          {exp.nombre_operacion}
                        </p>
                        {exp.numero_pedimento && (
                          <p className="text-[11px] font-mono text-blue-700 font-semibold mt-0.5">
                            {exp.numero_pedimento}
                          </p>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          prog.porcentaje === 100
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {prog.porcentaje}%
                      </span>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          prog.porcentaje === 100 ? 'bg-emerald-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${prog.porcentaje}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                      <span className="truncate">
                        {exp.carpeta ? `Carpeta: ${exp.carpeta}` : exp.proveedor || exp.tipo_operacion}
                      </span>
                      <span className="shrink-0 font-semibold">
                        {prog.completos}/{prog.total} docs
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* COLUMNA DERECHA: DETALLE DEL EXPEDIENTE SELECCIONADO */}
          {expedienteActivo && progresoActivo && (
            <section className="print-sheet lg:col-span-8 rounded-2xl bg-white border border-slate-200 shadow-sm p-5 sm:p-7 space-y-6">
              {/* CABECERA DEL EXPEDIENTE */}
              <div className="print-avoid-break rounded-xl bg-[#1E3A8A] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-blue-500/30 text-blue-100 text-[10px] font-bold uppercase">
                      {expedienteActivo.tipo_operacion}
                    </span>
                    {expedienteActivo.carpeta && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-400/20 text-cyan-100 text-[10px] font-bold">
                        <Folder className="w-3 h-3" />
                        {expedienteActivo.carpeta}
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg font-extrabold tracking-tight">
                    {expedienteActivo.nombre_operacion}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-blue-100 font-mono">
                    {expedienteActivo.numero_pedimento && (
                      <span><strong>Pedimento:</strong> {expedienteActivo.numero_pedimento}</span>
                    )}
                    {expedienteActivo.proveedor && (
                      <span className="font-sans"><strong>Proveedor:</strong> {expedienteActivo.proveedor}</span>
                    )}
                  </div>
                  {expedienteActivo.notas && (
                    <p className="text-[11px] text-blue-200 pt-0.5">{expedienteActivo.notas}</p>
                  )}
                </div>

                <div className="sm:text-right shrink-0">
                  <div className="text-[10px] uppercase tracking-widest text-blue-200">
                    CUMPLIMIENTO ART. 59 LA
                  </div>
                  <div className="text-3xl font-extrabold font-mono">
                    {progresoActivo.porcentaje}%
                  </div>
                  <div className="text-[11px] text-blue-200">
                    {progresoActivo.completos} de {progresoActivo.total} requisitos cubiertos
                  </div>
                </div>
              </div>

              {/* CHECKLIST DE 7 DOCUMENTOS CON SUBIDA A SUPABASE STORAGE */}
              <div className="space-y-3">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                  <ClipboardList className="w-4 h-4 text-blue-600" />
                  Checklist Documental (Art. 59 Ley Aduanera)
                </h3>

                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 overflow-hidden">
                  {CATALOGO_DOCS_ART_59.map((item) => {
                    const docGuardado = (expedienteActivo.documentos || []).find(
                      (d: any) => d.tipo_documento === item.key
                    );
                    const estado = docGuardado?.estado || 'pendiente';
                    const cargandoEste = procesandoDocKey === item.key;

                    return (
                      <div
                        key={item.key}
                        className="print-avoid-break p-3.5 sm:p-4 bg-white hover:bg-slate-50/50 transition-colors flex flex-col gap-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              {estado === 'cargado' ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              ) : estado === 'no_aplica' ? (
                                <Ban className="w-4 h-4 text-slate-400 shrink-0" />
                              ) : (
                                <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                              )}
                              <span className="text-xs font-extrabold text-slate-900">
                                {item.titulo}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 pl-6">{item.descripcion}</p>
                          </div>

                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 w-fit ${
                              estado === 'cargado'
                                ? 'bg-emerald-100 text-emerald-800'
                                : estado === 'no_aplica'
                                  ? 'bg-slate-200 text-slate-600'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {estado === 'cargado'
                              ? 'Cargado'
                              : estado === 'no_aplica'
                                ? 'No Aplica'
                                : 'Pendiente'}
                          </span>
                        </div>

                        {/* ARCHIVO CARGADO O CONTROLES */}
                        <div className="pl-6 flex flex-wrap items-center justify-between gap-2">
                          {estado === 'cargado' && docGuardado?.nombre_archivo ? (
                            <div className="flex items-center gap-2 text-[11px] bg-emerald-50 border border-emerald-200 text-emerald-900 px-2.5 py-1 rounded-lg max-w-full">
                              <FileText className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              <span className="font-semibold truncate max-w-[200px] sm:max-w-[280px]">
                                {docGuardado.nombre_archivo}
                              </span>
                              {docGuardado.tamano_bytes && (
                                <span className="text-[10px] text-emerald-700 shrink-0">
                                  ({formatTamano(docGuardado.tamano_bytes)})
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">
                              {estado === 'no_aplica'
                                ? 'Marcado como no aplicable para esta operación.'
                                : 'Sin archivo adjunto (PDF, Excel, CSV, XML o imagen, máx. 4.2 MB)'}
                            </span>
                          )}

                          <div className="no-print flex items-center gap-1.5 flex-wrap">
                            {cargandoEste ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 px-2 py-1">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Procesando...
                              </span>
                            ) : (
                              <>
                                {estado === 'cargado' && docGuardado?.id && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleDescargarDoc(docGuardado.id, item.key)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-[11px] font-semibold cursor-pointer"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>Ver / Descargar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleEliminarArchivo(expedienteActivo.id, docGuardado.id, item.key)
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                                      title="Eliminar archivo"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </>
                                )}

                                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-semibold cursor-pointer">
                                  <Upload className="w-3 h-3 text-blue-600" />
                                  <span>{estado === 'cargado' ? 'Reemplazar' : 'Subir archivo'}</span>
                                  <input
                                    type="file"
                                    accept=".pdf,.xml,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,image/jpeg,image/png,image/webp"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) handleSubirArchivo(expedienteActivo.id, item.key, f);
                                      e.target.value = '';
                                    }}
                                  />
                                </label>

                                {estado === 'no_aplica' ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCambiarEstadoDoc(expedienteActivo.id, item.key, 'pendiente')
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Reactivar</span>
                                  </button>
                                ) : (
                                  estado !== 'cargado' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCambiarEstadoDoc(expedienteActivo.id, item.key, 'no_aplica')
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-semibold cursor-pointer"
                                    >
                                      <span>No aplica</span>
                                    </button>
                                  )
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* CRUCE AUTOMÁTICO POR CARPETA CON LOS OTROS 3 MÓDULOS */}
              <div className="print-avoid-break rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                    <Folder className="w-4 h-4 text-indigo-600" />
                    Registros Vinculados en ComercIA+
                    {expedienteActivo.carpeta ? ` (Carpeta: ${expedienteActivo.carpeta})` : ''}
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                    {totalVinculados} vinculados
                  </span>
                </div>

                {!expedienteActivo.carpeta ? (
                  <p className="text-xs text-slate-500">
                    Este expediente no tiene carpeta asignada. Cuando coincida con el nombre de una carpeta usada en Clasificador, Auditor o MVE, aparecerán aquí automáticamente.
                  </p>
                ) : totalVinculados === 0 ? (
                  <p className="text-xs text-slate-500">
                    Aún no hay dictámenes, pre-glosas ni hojas MVE etiquetadas con la carpeta <strong>{expedienteActivo.carpeta}</strong>.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    {/* Dictámenes */}
                    <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-blue-800">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Clasificaciones ({clasifVinculadas.length})</span>
                      </div>
                      {clasifVinculadas.length === 0 ? (
                        <p className="text-[11px] text-slate-400">Ninguna</p>
                      ) : (
                        <ul className="space-y-1 text-[11px] text-slate-700">
                          {clasifVinculadas.slice(0, 5).map((c) => (
                            <li key={c.id} className="truncate">
                              <strong className="font-mono text-blue-700">{c.fraccion}</strong> · {c.arancel_igi}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* Auditorías */}
                    <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-800">
                        <FileSearch className="w-3.5 h-3.5" />
                        <span>Auditorías ({auditVinculadas.length})</span>
                      </div>
                      {auditVinculadas.length === 0 ? (
                        <p className="text-[11px] text-slate-400">Ninguna</p>
                      ) : (
                        <ul className="space-y-1 text-[11px] text-slate-700">
                          {auditVinculadas.slice(0, 5).map((a) => (
                            <li key={a.id} className="truncate">
                              <strong className="font-mono">{a.numero_pedimento}</strong> · {a.calificacion_cumplimiento ?? '-'}/100
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* Hojas MVE */}
                    <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-800">
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Hojas MVE ({mvesVinculadas.length})</span>
                      </div>
                      {mvesVinculadas.length === 0 ? (
                        <p className="text-[11px] text-slate-400">Ninguna</p>
                      ) : (
                        <ul className="space-y-1 text-[11px] text-slate-700">
                          {mvesVinculadas.slice(0, 5).map((m) => (
                            <li key={m.id} className="truncate">
                              <strong className="font-mono">{m.numero_factura}</strong> · {m.incoterm || '-'}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* ACCIONES FINALES DEL EXPEDIENTE */}
              <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={eliminandoExp}
                  onClick={() => handleEliminarExpediente(expedienteActivo.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{eliminandoExp ? 'Eliminando...' : 'Eliminar expediente'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 text-cyan-400" />
                  <span>Descargar Carátula de Expediente PDF</span>
                </button>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}