'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Paperclip,
  FileText,
  History,
  AlertTriangle,
  Download,
  Loader2,
  ChevronDown,
  Layers,
  Sparkles,
  X,
  ShieldCheck,
  Calculator,
  RefreshCw,
  Plus,
  EyeOff,
  User,
  LogOut,
  Lock,
  Mail,
  Zap,
  Info,
  Globe,
  Folder,
  FolderPlus,
  Check,
  CheckCircle2,
  FileSearch,
  FileSpreadsheet,
  FolderOpen,
  Trash2,
  Scale,
  ShieldAlert
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import AuditorPedimento from '@/components/AuditorPedimento';
import AsistenteMVE from '@/components/AsistenteMVE';
import ExpedienteElectronico from '@/components/ExpedienteElectronico';
import ClasificadorFactura from '@/components/ClasificadorFactura';

interface CapituloDisponible {
  capitulo: string;
  nombre: string;
  ejemplo: string;
  totalFracciones: number;
}

interface PerfilUsuario {
  id: string;
  email: string | null;
  plan: string;
  limite_consultas: number;
  consultas_usadas: number;
}

type ModoTratado = 'general' | 'tmec' | 'otro_tlc';
type ModuloActivo = 'clasificador' | 'auditor' | 'mve' | 'expediente';
type ModoClasificador = 'producto' | 'factura';

export default function Home() {
  // Navegación entre módulos
  const [moduloActivo, setModuloActivo] = useState<ModuloActivo>('clasificador');
  const [modoClasificador, setModoClasificador] = useState<ModoClasificador>('producto');
  const [resultadoFacturaHistorial, setResultadoFacturaHistorial] = useState<any>(null);

  // Estados de autenticación y cuota de usuario
  const [session, setSession] = useState<any>(null);
  const [verificandoSesion, setVerificandoSesion] = useState(true);
  const [perfil, setPerfil] = useState<PerfilUsuario | null>(null);
  const [modoAuth, setModoAuth] = useState<'login' | 'register'>('login');
  const [emailAuth, setEmailAuth] = useState('');
  const [passwordAuth, setPasswordAuth] = useState('');
  const [cargandoAuth, setCargandoAuth] = useState(false);
  const [errorAuth, setErrorAuth] = useState<string | null>(null);
  const [mensajeAuth, setMensajeAuth] = useState<string | null>(null);

  // Estados del clasificador
  const [descripcion, setDescripcion] = useState('');
  const [carpetaNueva, setCarpetaNueva] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [certificadoOrigen, setCertificadoOrigen] = useState<File | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<any>(null);
  const [folioDictamen, setFolioDictamen] = useState<string>('DICT-001');
  const [fechaEmision, setFechaEmision] = useState<string>('');
  const [solicitante, setSolicitante] = useState<string>('');
  const [historial, setHistorial] = useState<any[]>([]);
  const [mostrarInfoConfianza, setMostrarInfoConfianza] = useState<boolean>(false);

  // Buscador y carpetas del historial
  const [busquedaHistorial, setBusquedaHistorial] = useState('');
  const [carpetaFiltro, setCarpetaFiltro] = useState<string>('__TODAS__');
  const [editandoCarpetaId, setEditandoCarpetaId] = useState<string | number | null>(null);
  const [textoCarpetaEdit, setTextoCarpetaEdit] = useState<string>('');
  const [guardandoCarpeta, setGuardandoCarpeta] = useState<boolean>(false);
  const [eliminandoId, setEliminandoId] = useState<string | number | null>(null);

  const [capitulos, setCapitulos] = useState<CapituloDisponible[]>([]);
  const [capituloActivo, setCapituloActivo] = useState<CapituloDisponible | null>(null);
  const [menuCapitulosAbierto, setMenuCapitulosAbierto] = useState(false);
  const [busquedaCapitulo, setBusquedaCapitulo] = useState('');

  // Control opcional para el Simulador Financiero de Importación
  const [mostrarSimulador, setMostrarSimulador] = useState<boolean>(false);

  // Estados para la Calculadora de Land Cost y Tratados
  const [valorComercial, setValorComercial] = useState<string>('9000');
  const [incrementables, setIncrementables] = useState<string>('1840');
  const [tipoCambio, setTipoCambio] = useState<string>('17.0147');
  const [modoTratado, setModoTratado] = useState<ModoTratado>('general');
  const [igiPreferencial, setIgiPreferencial] = useState<string>('0');
  const [exentarDtaOtroTlc, setExentarDtaOtroTlc] = useState<boolean>(false);

  // Estado de sincronización DOF
  const [sincronizandoDof, setSincronizandoDof] = useState(false);
  const [mensajeDof, setMensajeDof] = useState<string | null>(null);

  // Parámetros dinámicos cargados desde Supabase (tabla parametros_aduanales)
  const [prvFijo, setPrvFijo] = useState<number>(383.00);
  const [dtaTasa, setDtaTasa] = useState<number>(0.008);
  const [ivaTasa, setIvaTasa] = useState<number>(0.16);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cooInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let activo = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!activo) return;
      setSession(data.session ?? null);
      setVerificandoSesion(false);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession ?? null);
      if (!newSession) {
        setPerfil(null);
        setHistorial([]);
        setResultado(null);
        setResultadoFacturaHistorial(null);
      }
    });

    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuCapitulosAbierto(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      activo = false;
      authListener.subscription.unsubscribe();
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (session?.access_token) {
      cargarHistorialYPerfil(session.access_token);
      cargarCapitulos();
      cargarParametrosAduanales();
    }
  }, [session?.access_token]);

  const aplicarTratadoDesdeDictamen = (dictamen?: any) => {
    setMostrarInfoConfianza(false);
    setMostrarSimulador(false);

    const coo = dictamen?.analisis_coo;
    if (
      coo?.presente &&
      coo?.producto_cubierto &&
      coo?.estatus_validez !== 'Inválido' &&
      (coo?.modo_simulador === 'tmec' || coo?.modo_simulador === 'otro_tlc')
    ) {
      setModoTratado(coo.modo_simulador);
      setIgiPreferencial(String(coo.igi_preferencial_sugerido ?? 0));
      setExentarDtaOtroTlc(Boolean(coo.exenta_dta));
      return;
    }

    setModoTratado('general');
    setIgiPreferencial('0');
    setExentarDtaOtroTlc(false);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCargandoAuth(true);
    setErrorAuth(null);
    setMensajeAuth(null);

    try {
      if (modoAuth === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: emailAuth.trim(),
          password: passwordAuth,
        });
        if (err) throw err;
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email: emailAuth.trim(),
          password: passwordAuth,
        });
        if (err) throw err;
        if (!data.session) {
          setMensajeAuth('Cuenta creada. Revisa tu correo para confirmar tu acceso.');
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Error de autenticación.';
      if (msg.includes('Invalid login credentials')) {
        setErrorAuth('Correo o contraseña incorrectos.');
      } else if (msg.includes('User already registered')) {
        setErrorAuth('Este correo ya está registrado. Cambia a "Iniciar sesión".');
      } else if (msg.includes('Password should be at least')) {
        setErrorAuth('La contraseña debe tener al menos 6 caracteres.');
      } else {
        setErrorAuth(msg);
      }
    } finally {
      setCargandoAuth(false);
    }
  };

  const handleCerrarSesion = async () => {
    await supabase.auth.signOut();
    setEmailAuth('');
    setPasswordAuth('');
    setError(null);
  };

  const formatearFechaActual = () => {
    return new Date().toLocaleDateString('es-MX', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const generarFolio = (rawId?: string | number) => {
    if (rawId !== undefined && rawId !== null && String(rawId).trim() !== '') {
      const limpio = String(rawId).slice(0, 8).toUpperCase();
      return `CIA-${limpio}`;
    }
    const aleatorio = Math.floor(100000 + Math.random() * 900000);
    return `CIA-${aleatorio}`;
  };

  const obtenerEstiloConfianza = (nivel?: string) => {
    const limpio = (nivel || '').trim().toLowerCase();
    if (limpio === 'alto') return 'text-emerald-700';
    if (limpio === 'medio') return 'text-amber-600';
    if (limpio === 'bajo') return 'text-rose-600';
    return 'text-slate-900';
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

  const cargarHistorialYPerfil = async (token?: string) => {
    const accessToken = token || session?.access_token;
    if (!accessToken) return;
    try {
      const res = await fetch('/api/clasificar', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setHistorial(Array.isArray(data.historial) ? data.historial : []);
        if (data.perfil) setPerfil(data.perfil);
      }
    } catch (e) {
      console.error('Error cargando historial:', e);
    }
  };

  const cargarCapitulos = async () => {
    try {
      const res = await fetch('/api/capitulos');
      if (res.ok) {
        const data: CapituloDisponible[] = await res.json();
        setCapitulos(data);
        if (data.length > 0) {
          setCapituloActivo(data[0]);
        }
      }
    } catch (e) {
      console.error('Error cargando capítulos:', e);
    }
  };

  const cargarParametrosAduanales = async () => {
    try {
      const { data, error } = await supabase
        .from('parametros_aduanales')
        .select('clave, valor');

      if (error || !data) return;

      const mapa = new Map<string, number>();
      data.forEach((row: { clave: string; valor: number | string }) => {
        mapa.set(row.clave, Number(row.valor));
      });

      if (mapa.has('TIPO_CAMBIO_DOF')) {
        setTipoCambio(String(mapa.get('TIPO_CAMBIO_DOF')));
      }
      if (mapa.has('PRV_FIJO')) setPrvFijo(mapa.get('PRV_FIJO')!);
      if (mapa.has('DTA_TASA')) setDtaTasa(mapa.get('DTA_TASA')!);
      if (mapa.has('IVA_TASA')) setIvaTasa(mapa.get('IVA_TASA')!);
    } catch (e) {
      console.error('Error cargando parametros_aduanales:', e);
    }
  };

  const handleSincronizarDof = async () => {
    setSincronizandoDof(true);
    setMensajeDof(null);
    try {
      const res = await fetch('/api/parametros/dof', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo sincronizar el tipo de cambio.');
      }
      setTipoCambio(String(data.tipoCambio));
      setMensajeDof(
        `Vigente${data.fechaDof ? ` (${data.fechaDof})` : ''}: $${data.tipoCambio} MXN · ${data.fuente || 'DOF'}`
      );
    } catch (err: any) {
      setMensajeDof(err.message || 'Error al sincronizar');
    } finally {
      setSincronizandoDof(false);
    }
  };

  const seleccionarCapitulo = (cap: CapituloDisponible) => {
    setCapituloActivo(cap);
    setDescripcion(cap.ejemplo);
    setModuloActivo('clasificador');
    setModoClasificador('producto');
    setMenuCapitulosAbierto(false);
    setBusquedaCapitulo('');
    setError(null);
  };

  const handleClasificar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!descripcion.trim() && !archivo && !certificadoOrigen) {
      setError('Por favor ingresa una descripción técnica o adjunta un archivo.');
      return;
    }

    if (!session?.access_token) {
      setError('Tu sesión expiró. Vuelve a iniciar sesión.');
      return;
    }

    const pesoTotal = (archivo?.size || 0) + (certificadoOrigen?.size || 0);
    if (pesoTotal > 4.2 * 1024 * 1024) {
      setError('Los archivos adjuntos superan 4.2 MB en conjunto. Comprime el PDF antes de subirlo.');
      return;
    }

    setCargando(true);
    setError(null);
    setResultado(null);

    try {
      const formData = new FormData();
      formData.append('descripcionProducto', descripcion);
      if (carpetaNueva.trim()) {
        formData.append('carpeta', carpetaNueva.trim());
      }
      if (archivo) {
        formData.append('archivo', archivo);
      }
      if (certificadoOrigen) {
        formData.append('certificadoOrigen', certificadoOrigen);
      }

      const res = await fetch('/api/clasificar', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error al clasificar la mercancía.');
      }

      setResultado(data);
      if (data.perfil_actualizado) {
        setPerfil(data.perfil_actualizado);
      }
      setFolioDictamen(generarFolio(data?.id ?? data?.folio));
      setFechaEmision(formatearFechaActual());
      aplicarTratadoDesdeDictamen(data);
      cargarHistorialYPerfil(session.access_token);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  };

  const handleGuardarCarpeta = async (id: string | number) => {
    if (!session?.access_token) return;
    setGuardandoCarpeta(true);
    try {
      const res = await fetch('/api/clasificar', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ id, carpeta: textoCarpetaEdit.trim() }),
      });

      if (res.ok) {
        const data = await res.json();
        setHistorial((prev) =>
          prev.map((item) => (item.id === id ? { ...item, carpeta: data.carpeta } : item))
        );
        if (resultado?.id === id) {
          setResultado((prev: any) => (prev ? { ...prev, carpeta: data.carpeta } : prev));
        }
        if (resultadoFacturaHistorial?.id === id) {
          setResultadoFacturaHistorial((prev: any) =>
            prev ? { ...prev, carpeta: data.carpeta } : prev
          );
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

  const handleEliminarHistorial = async (id: string | number) => {
    if (!session?.access_token) return;
    const confirmar = window.confirm('¿Seguro que deseas eliminar este dictamen del historial?');
    if (!confirmar) return;

    setEliminandoId(id);
    try {
      const res = await fetch(`/api/clasificar?id=${encodeURIComponent(String(id))}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (res.ok) {
        setHistorial((prev) => prev.filter((item) => item.id !== id));
        if (resultado?.id === id) setResultado(null);
        if (resultadoFacturaHistorial?.id === id) setResultadoFacturaHistorial(null);
      }
    } catch (e) {
      console.error('Error eliminando dictamen:', e);
    } finally {
      setEliminandoId(null);
    }
  };

  const imprimirDictamen = () => {
    if (!fechaEmision) {
      setFechaEmision(formatearFechaActual());
    }
    window.print();
  };

  // Funciones formateadoras estándar México (Coma para miles, punto para decimales)
  const formatExacto = (num: number) =>
    num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const formatPedimento = (num: number) =>
    num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const formatEntero = (num: number) =>
    Math.round(num).toLocaleString('en-US');

  // Cálculos dinámicos de Land Cost
  const vcNum = parseFloat(valorComercial) || 0;
  const incNum = parseFloat(incrementables) || 0;
  const tcNum = parseFloat(tipoCambio) || 1;

  const vaUSD = vcNum + incNum;
  const vaMXNExacto = vaUSD * tcNum;
  const vaMXNPedimento = Math.round(vaMXNExacto);

  const parsearTasaIgi = (igiStr: string) => {
    if (!igiStr) return 0;
    const limpio = igiStr.trim();
    if (/exent|^ex\.?$|prohibid/i.test(limpio)) return 0;
    const match = limpio.match(/(\d+(\.\d+)?)/);
    if (match) {
      return parseFloat(match[1]) / 100;
    }
    return 0;
  };

  const tasaIgiGeneral = resultado ? parsearTasaIgi(resultado.arancel_igi) : 0.15;
  const igiPrefNum = Math.max(0, Math.min(100, parseFloat(igiPreferencial) || 0));
  const tasaIgiAplicada = modoTratado === 'general' ? tasaIgiGeneral : igiPrefNum / 100;

  const igiExacto = vaMXNExacto * tasaIgiAplicada;
  const igiPedimento = Math.round(igiExacto);

  // DTA según Art. 49 LFD y exención por Tratado (T-MEC exenta DTA; otros TLC opcional)
  const dtaExentoPorTratado =
    modoTratado === 'tmec' || (modoTratado === 'otro_tlc' && exentarDtaOtroTlc);
  const dtaExacto = dtaExentoPorTratado ? 0 : vaMXNExacto * dtaTasa;
  const dtaPedimento = Math.round(dtaExacto);

  // Base IVA = VA + IGI + DTA
  const baseIvaExacta = vaMXNExacto + igiExacto + dtaExacto;

  // IVA dinámico: usa iva_aplicable del dictamen (ej. 0% alimentos/medicamentos) o tasa general de Supabase
  const parsearTasaIva = (ivaStr?: string) => {
    if (!ivaStr || !ivaStr.trim()) return ivaTasa;
    const limpio = ivaStr.trim();
    if (/exent|tasa\s*0|^0(\.0+)?%?$/i.test(limpio)) return 0;
    const match = limpio.match(/(\d+(\.\d+)?)/);
    if (match) {
      return parseFloat(match[1]) / 100;
    }
    return ivaTasa;
  };

  const tasaIvaAplicada = resultado ? parsearTasaIva(resultado.iva_aplicable) : ivaTasa;
  const etiquetaIva = resultado?.iva_aplicable?.trim()
    ? resultado.iva_aplicable.trim()
    : `${(tasaIvaAplicada * 100).toFixed(0)}%`;

  const ivaExacto = baseIvaExacta * tasaIvaAplicada;
  const ivaPedimento = Math.round(ivaExacto);

  const totalExacto = igiExacto + dtaExacto + ivaExacto + prvFijo;
  const totalPedimento = igiPedimento + dtaPedimento + ivaPedimento + prvFijo;

  // Comparativa para mostrar ahorro estimado cuando se activa T-MEC u otro TLC
  const igiGeneralExacto = vaMXNExacto * tasaIgiGeneral;
  const dtaGeneralExacto = vaMXNExacto * dtaTasa;
  const ivaGeneralExacto = (vaMXNExacto + igiGeneralExacto + dtaGeneralExacto) * tasaIvaAplicada;
  const totalGeneralExacto = igiGeneralExacto + dtaGeneralExacto + ivaGeneralExacto + prvFijo;
  const ahorroTratadoExacto = Math.max(0, totalGeneralExacto - totalExacto);

  const etiquetaRegimenSimulador =
    modoTratado === 'tmec'
      ? 'T-MEC (Certificado de Origen)'
      : modoTratado === 'otro_tlc'
        ? 'Otro TLC (Certificado de Origen)'
        : 'Tarifa General (Sin tratado)';

  const etiquetaTasaIgiTabla =
    modoTratado === 'general'
      ? `${resultado?.arancel_igi || '0%'} sobre VA`
      : igiPrefNum === 0
        ? `Exento (0%) Preferencial ${modoTratado === 'tmec' ? 'T-MEC' : 'TLC'}`
        : `${igiPrefNum}% Preferencial ${modoTratado === 'tmec' ? 'T-MEC' : 'TLC'}`;

  // Normalización segura de alertas_riesgo (acepta arreglo o texto)
  const alertasRiesgo: string[] = Array.isArray(resultado?.alertas_riesgo)
    ? resultado.alertas_riesgo.filter((a: any) => typeof a === 'string' && a.trim() !== '')
    : typeof resultado?.alertas_riesgo === 'string' && resultado.alertas_riesgo.trim() !== ''
      ? [resultado.alertas_riesgo.trim()]
      : [];

  // Estado de cuota del usuario
  const esAdmin = perfil?.plan === 'admin';
  const consultasRestantes = perfil
    ? Math.max(0, perfil.limite_consultas - perfil.consultas_usadas)
    : null;
  const limiteAlcanzado = Boolean(perfil && !esAdmin && consultasRestantes === 0);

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
      String(item.fraccion || '').toLowerCase().includes(q) ||
      String(item.nico || '').toLowerCase().includes(q) ||
      String(item.descripcion_usuario || '').toLowerCase().includes(q) ||
      String(item.descripcion_oficial || '').toLowerCase().includes(q) ||
      carpetaItem.toLowerCase().includes(q)
    );
  });

  // Filtro rápido para el menú de 97 capítulos
  const capitulosFiltrados = capitulos.filter((cap) => {
    const q = busquedaCapitulo.trim().toLowerCase();
    if (!q) return true;
    return (
      cap.capitulo.toLowerCase().includes(q) ||
      cap.nombre.toLowerCase().includes(q)
    );
  });

  // 4 capítulos destacados para los botones de ejemplo rápido
  const capitulosEjemplos = capitulos.filter((c) =>
    ['62', '69', '84', '87'].includes(c.capitulo)
  );
  const ejemplosVisibles =
    capitulosEjemplos.length > 0 ? capitulosEjemplos : capitulos.slice(0, 4);

  // PANTALLA DE CARGA INICIAL
  if (verificandoSesion) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 className="w-7 h-7 animate-spin text-blue-700" />
        <p className="text-xs font-semibold">Cargando ComercIA+...</p>
      </div>
    );
  }

  // PANTALLA DE ACCESO (LOGIN / REGISTRO)
  if (!session) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-10 font-sans text-slate-900">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200/90 shadow-lg p-7 sm:p-8 space-y-6">
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-[#0F172A] to-[#1E3A8A] border border-blue-900/20 shadow-sm">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9" stroke="#38BDF8" strokeWidth="1.5" strokeDasharray="3 3"/>
                <path d="M12 6.5L17 15.5H7L12 6.5Z" stroke="#60A5FA" strokeWidth="1.75" strokeLinejoin="round"/>
                <circle cx="12" cy="6.5" r="2" fill="#38BDF8"/>
                <circle cx="17" cy="15.5" r="2" fill="#2563EB"/>
                <circle cx="7" cy="15.5" r="2" fill="#93C5FD"/>
              </svg>
            </div>
            <div className="flex items-center gap-0.5 text-2xl font-extrabold tracking-tight text-slate-900">
              Comerc<span className="text-blue-600">IA</span>
              <span className="text-cyan-500 font-black">+</span>
            </div>
            <p className="text-xs text-slate-500">
              Inteligencia Aduanera, Clasificación LIGIE 2026 & Land Cost
            </p>
          </div>

          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setModoAuth('login');
                setErrorAuth(null);
                setMensajeAuth(null);
              }}
              className={`py-2 rounded-lg transition-all cursor-pointer ${
                modoAuth === 'login'
                  ? 'bg-white text-blue-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setModoAuth('register');
                setErrorAuth(null);
                setMensajeAuth(null);
              }}
              className={`py-2 rounded-lg transition-all cursor-pointer ${
                modoAuth === 'register'
                  ? 'bg-white text-blue-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Correo electrónico</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={emailAuth}
                  onChange={(e) => setEmailAuth(e.target.value)}
                  placeholder="tu@correo.com"
                  className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 pl-9 pr-3 py-2.5 text-sm outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Contraseña</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={passwordAuth}
                  onChange={(e) => setPasswordAuth(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 pl-9 pr-3 py-2.5 text-sm outline-none"
                />
              </div>
            </div>

            {errorAuth && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorAuth}</span>
              </div>
            )}

            {mensajeAuth && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                {mensajeAuth}
              </div>
            )}

            <button
              type="submit"
              disabled={cargandoAuth}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#1E3A8A] hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors shadow-sm cursor-pointer"
            >
              {cargandoAuth ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Procesando...</span>
                </>
              ) : (
                <span>{modoAuth === 'login' ? 'Entrar a ComercIA+' : 'Crear cuenta gratuita'}</span>
              )}
            </button>
          </form>

          {modoAuth === 'register' && (
            <p className="text-[11px] text-center text-slate-500">
              Las cuentas nuevas incluyen <strong>10 clasificaciones gratuitas</strong> con historial privado.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans selection:bg-blue-600/15 selection:text-blue-900">
      <style jsx global>{`
        @media print {
          @page {
            size: letter portrait;
            margin: 12mm;
          }
          body {
            background: #ffffff !important;
            color: #0f172a !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print {
            display: none !important;
          }
          .print-sheet {
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
          }
          .print-avoid-break {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          table, tr, td, th {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>

      {/* HEADER CORPORATIVO CLARO ESTILO SAAS EMPRESARIAL */}
      <header className="no-print sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0F172A] to-[#1E3A8A] border border-blue-900/20 shadow-sm">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9" stroke="#38BDF8" strokeWidth="1.5" strokeDasharray="3 3"/>
                <path d="M12 6.5L17 15.5H7L12 6.5Z" stroke="#60A5FA" strokeWidth="1.75" strokeLinejoin="round"/>
                <circle cx="12" cy="6.5" r="2" fill="#38BDF8"/>
                <circle cx="17" cy="15.5" r="2" fill="#2563EB"/>
                <circle cx="7" cy="15.5" r="2" fill="#93C5FD"/>
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-0.5 text-xl font-extrabold tracking-tight text-slate-900">
                Comerc<span className="text-blue-600">IA</span>
                <span className="text-cyan-500 font-black">+</span>
              </div>
              <p className="text-xs font-medium text-slate-500 truncate">
                Inteligencia Aduanera & Cumplimiento LIGIE
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* CONTADOR DE CONSULTAS */}
            {perfil && (
              <div
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                  esAdmin
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : limiteAlcanzado
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
                title={session.user?.email || ''}
              >
                <Zap className="w-3.5 h-3.5 text-blue-600" />
                <span>
                  {esAdmin
                    ? 'Admin · Ilimitado'
                    : `${consultasRestantes} / ${perfil.limite_consultas} consultas`}
                </span>
              </div>
            )}

            {/* MENÚ DE CAPÍTULOS */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setMenuCapitulosAbierto(!menuCapitulosAbierto)}
                className="flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold bg-blue-50/80 hover:bg-blue-100/80 text-blue-900 border border-blue-200/80 transition-all shadow-xs cursor-pointer"
              >
                <span className="h-2 w-2 rounded-full bg-blue-600 animate-pulse" />
                <span className="hidden md:inline">
                  {capitulos.length > 5
                    ? `TIGIE Completa: ${capitulos.length} Capítulos`
                    : capitulos.length > 0
                      ? `Capítulos: ${capitulos.length}`
                      : 'Cargando...'}
                </span>
                <span className="md:hidden">TIGIE ({capitulos.length || '...'})</span>
                <ChevronDown className={`w-3.5 h-3.5 text-blue-600 transition-transform ${menuCapitulosAbierto ? 'rotate-180' : ''}`} />
              </button>

              {menuCapitulosAbierto && (
                <div className="absolute right-0 mt-2.5 w-80 sm:w-96 rounded-2xl bg-white border border-slate-200 shadow-xl p-2 z-50">
                  <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-blue-600" />
                      Capítulos en Base de Datos ({capitulos.length})
                    </span>
                    <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                      En vivo
                    </span>
                  </div>

                  {capitulos.length > 5 && (
                    <div className="px-2 pt-2">
                      <input
                        type="text"
                        value={busquedaCapitulo}
                        onChange={(e) => setBusquedaCapitulo(e.target.value)}
                        placeholder="Buscar capítulo (ej. 62, café, 85, textil...)"
                        className="w-full rounded-lg bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:border-blue-500 outline-none"
                      />
                    </div>
                  )}

                  <div className="mt-1.5 space-y-1 max-h-80 overflow-y-auto pr-1">
                    {capitulosFiltrados.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-4">
                        Sin coincidencias para &ldquo;{busquedaCapitulo}&rdquo;
                      </p>
                    ) : (
                      capitulosFiltrados.map((cap) => (
                        <button
                          key={cap.capitulo}
                          type="button"
                          onClick={() => seleccionarCapitulo(cap)}
                          className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                            capituloActivo?.capitulo === cap.capitulo
                              ? 'bg-blue-50 border border-blue-200'
                              : 'hover:bg-slate-50 border border-transparent'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                              <span className="text-blue-600 shrink-0">Cap. {cap.capitulo}</span>
                              <span className="text-slate-300">•</span>
                              <span className="text-slate-700">{cap.nombre}</span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Clic para cargar ejemplo en el clasificador
                            </p>
                          </div>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 shrink-0">
                            {cap.totalFracciones} frac.
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* BOTÓN CERRAR SESIÓN */}
            <button
              type="button"
              onClick={handleCerrarSesion}
              title={`Cerrar sesión (${session.user?.email || ''})`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold text-slate-600 hover:text-rose-700 bg-slate-100 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      {/* CONTENIDO PRINCIPAL */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* SELECTOR DE MÓDULOS */}
        <nav className="no-print flex flex-wrap items-center gap-2 rounded-2xl bg-white border border-slate-200/90 p-1.5 shadow-2xs w-full sm:w-fit">
          <button
            type="button"
            onClick={() => setModuloActivo('clasificador')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              moduloActivo === 'clasificador'
                ? 'bg-[#1E3A8A] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Clasificador Arancelario</span>
          </button>

          <button
            type="button"
            onClick={() => setModuloActivo('auditor')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              moduloActivo === 'auditor'
                ? 'bg-[#1E3A8A] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <FileSearch className="w-4 h-4" />
            <span>Auditor de Pedimentos</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider font-extrabold ${
                moduloActivo === 'auditor'
                  ? 'bg-cyan-400/20 text-cyan-200'
                  : 'bg-indigo-50 text-indigo-700'
              }`}
            >
              Pre-Glosa
            </span>
          </button>

          <button
            type="button"
            onClick={() => setModuloActivo('mve')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              moduloActivo === 'mve'
                ? 'bg-[#1E3A8A] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Asistente MVE</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider font-extrabold ${
                moduloActivo === 'mve'
                  ? 'bg-emerald-400/20 text-emerald-200'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              VUCEM
            </span>
          </button>

          <button
            type="button"
            onClick={() => setModuloActivo('expediente')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              moduloActivo === 'expediente'
                ? 'bg-[#1E3A8A] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            <span>Expediente</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider font-extrabold ${
                moduloActivo === 'expediente'
                  ? 'bg-amber-400/20 text-amber-200'
                  : 'bg-blue-50 text-blue-700'
              }`}
            >
              Art. 59
            </span>
          </button>
        </nav>

        {moduloActivo === 'auditor' ? (
          <AuditorPedimento
            accessToken={session.access_token}
            limiteAlcanzado={limiteAlcanzado}
            limiteConsultas={perfil?.limite_consultas}
            onPerfilActualizado={(nuevoPerfil) => setPerfil(nuevoPerfil)}
            onIrAExpediente={() => setModuloActivo('expediente')}
          />
        ) : moduloActivo === 'mve' ? (
          <AsistenteMVE
            accessToken={session.access_token}
            limiteAlcanzado={limiteAlcanzado}
            limiteConsultas={perfil?.limite_consultas}
            tipoCambioInicial={tipoCambio}
            onPerfilActualizado={(nuevoPerfil) => setPerfil(nuevoPerfil)}
          />
        ) : moduloActivo === 'expediente' ? (
          <ExpedienteElectronico accessToken={session.access_token} />
        ) : (
          <div className="space-y-8">
            {/* TARJETA PRINCIPAL DEL CLASIFICADOR (PRODUCTO INDIVIDUAL O FACTURA MULTI-PARTIDA) */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-sm print:border-0 print:shadow-none print:p-0 print:bg-transparent">
              <div className="no-print flex flex-col md:flex-row md:items-start justify-between gap-4 mb-6">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 text-[11px] font-bold uppercase tracking-wider mb-2">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Motor Merceológico LIGIE / TIGIE · Multilingüe (ES / EN / ZH)
                  </div>
                  <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                    Clasificación Arancelaria Asistida y Detección de NOMs
                  </h1>
                  <p className="text-sm text-slate-500 mt-1">
                    {modoClasificador === 'producto'
                      ? 'Describe la mercancía en cualquier idioma, adjunta ficha técnica/foto y opcionalmente su Certificado de Origen (C.O.O.).'
                      : 'Sube una factura comercial completa (en español, inglés o chino) + C.O.O. opcional para pre-clasificar todas sus partidas.'}
                  </p>
                </div>

                {/* SELECTOR DE MODO: PRODUCTO INDIVIDUAL VS FACTURA MULTI-PARTIDA */}
                <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold shrink-0 self-start">
                  <button
                    type="button"
                    onClick={() => setModoClasificador('producto')}
                    className={`px-3 py-2 rounded-lg transition-all cursor-pointer ${
                      modoClasificador === 'producto'
                        ? 'bg-white text-blue-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Producto individual
                  </button>
                  <button
                    type="button"
                    onClick={() => setModoClasificador('factura')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg transition-all cursor-pointer ${
                      modoClasificador === 'factura'
                        ? 'bg-[#1E3A8A] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Factura (Multi-partida)</span>
                  </button>
                </div>
              </div>

              {modoClasificador === 'factura' ? (
                <ClasificadorFactura
                  accessToken={session.access_token}
                  limiteAlcanzado={limiteAlcanzado}
                  limiteConsultas={perfil?.limite_consultas}
                  carpetasDisponibles={carpetasDisponibles}
                  resultadoExterno={resultadoFacturaHistorial}
                  onResultadoGuardado={(data) => {
                    if (data.perfil_actualizado) {
                      setPerfil(data.perfil_actualizado);
                    }
                    cargarHistorialYPerfil(session.access_token);
                  }}
                />
              ) : (
                <>
                  <form onSubmit={handleClasificar} className="no-print space-y-4">
                    <div className="relative">
                      <textarea
                        rows={4}
                        value={descripcion}
                        onChange={(e) => setDescripcion(e.target.value)}
                        placeholder="Ej: 100% Virgin Wool woven fabric, carded wool, 261 yards... / o descripción en español o chino"
                        className="w-full rounded-xl bg-slate-50/70 border border-slate-200 focus:bg-white focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 px-4 py-3.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all resize-none"
                      />
                      {descripcion && (
                        <button
                          type="button"
                          onClick={() => setDescripcion('')}
                          className="absolute top-3 right-3 text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100"
                          title="Limpiar texto"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* BARRA DE ADJUNTOS (FICHA/FOTO + C.O.O.) Y EJEMPLOS */}
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {/* ADJUNTO 1: FICHA TÉCNICA / FOTO / EXCEL */}
                          <div className="inline-flex items-center gap-1">
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept=".pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,image/jpeg,image/png,image/webp"
                              onChange={(e) => setArchivo(e.target.files?.[0] || null)}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                archivo
                                  ? 'bg-blue-50 border-blue-300 text-blue-800'
                                  : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700'
                              }`}
                            >
                              <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span className="truncate max-w-[200px]">
                                {archivo ? archivo.name : 'Ficha Técnica (PDF / Excel) o Foto'}
                              </span>
                            </button>
                            {archivo && (
                              <button
                                type="button"
                                onClick={() => {
                                  setArchivo(null);
                                  if (fileInputRef.current) fileInputRef.current.value = '';
                                }}
                                className="p-1 rounded-md text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Quitar archivo"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {/* ADJUNTO 2: CERTIFICADO DE ORIGEN (C.O.O.) */}
                          <div className="inline-flex items-center gap-1">
                            <input
                              ref={cooInputRef}
                              type="file"
                              accept=".pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,image/jpeg,image/png,image/webp"
                              onChange={(e) => setCertificadoOrigen(e.target.files?.[0] || null)}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={() => cooInputRef.current?.click()}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                certificadoOrigen
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                  : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-400 hover:text-emerald-700'
                              }`}
                              title="Detecta automáticamente T-MEC, TLCUEM u otros tratados y aplica preferencia en el simulador"
                            >
                              <Globe className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate max-w-[200px]">
                                {certificadoOrigen ? `C.O.O.: ${certificadoOrigen.name}` : 'Adjuntar C.O.O. (Tratado)'}
                              </span>
                            </button>
                            {certificadoOrigen && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCertificadoOrigen(null);
                                  if (cooInputRef.current) cooInputRef.current.value = '';
                                }}
                                className="p-1 rounded-md text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Quitar C.O.O."
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {ejemplosVisibles.length > 0 && (
                          <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap">
                            <span className="flex items-center gap-1 font-medium text-slate-500">
                              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                              Ejemplos:
                            </span>
                            {ejemplosVisibles.map((cap) => (
                              <button
                                key={cap.capitulo}
                                type="button"
                                onClick={() => seleccionarCapitulo(cap)}
                                className="px-2 py-1 rounded-md bg-white hover:bg-blue-50 text-blue-700 border border-slate-200 hover:border-blue-300 font-semibold transition-colors shadow-2xs cursor-pointer"
                              >
                                Cap. {cap.capitulo}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {limiteAlcanzado && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                          Has utilizado tus <strong>{perfil?.limite_consultas}</strong> consultas disponibles. Contacta al administrador para ampliar tu plan.
                        </span>
                      </div>
                    )}

                    {/* CARPETA OPCIONAL + BOTÓN CLASIFICAR */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2 flex-1 max-w-sm">
                        <Folder className="w-4 h-4 text-slate-400 shrink-0" />
                        <input
                          type="text"
                          list="carpetas-sugeridas"
                          value={carpetaNueva}
                          onChange={(e) => setCarpetaNueva(e.target.value)}
                          maxLength={60}
                          placeholder="Carpeta / Cliente / Referencia (opcional)"
                          className="w-full rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 outline-none"
                        />
                        <datalist id="carpetas-sugeridas">
                          {carpetasDisponibles.map((c) => (
                            <option key={c} value={c} />
                          ))}
                        </datalist>
                      </div>

                      <button
                        type="submit"
                        disabled={cargando || limiteAlcanzado}
                        className="flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm text-white bg-[#1E3A8A] hover:bg-blue-800 disabled:opacity-50 transition-all shadow-md shadow-blue-900/15 cursor-pointer shrink-0"
                      >
                        {cargando ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Analizando Merceología...</span>
                          </>
                        ) : (
                          <>
                            <Search className="w-4 h-4" />
                            <span>Clasificar Mercancía</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>

                  {error && (
                    <div className="no-print mt-5 rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* FICHA EJECUTIVA DE CLASIFICACIÓN MERCEOLÓGICA (PRODUCTO INDIVIDUAL) */}
            {modoClasificador === 'producto' && resultado && (
              <section className="print-sheet rounded-2xl bg-white text-slate-900 p-6 sm:p-8 shadow-md border border-slate-200 space-y-6">
                {/* CAMPO OPCIONAL DE SOLICITANTE / RESPONSABLE (SOLO EN PANTALLA) */}
                <div className="no-print rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <User className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Solicitante o Responsable del Dictamen (opcional para el PDF):</span>
                  </div>
                  <input
                    type="text"
                    value={solicitante}
                    onChange={(e) => setSolicitante(e.target.value)}
                    placeholder="Ej. Nombre del solicitante o área..."
                    className="w-full sm:w-72 rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-600 outline-none"
                  />
                </div>

                {/* ENCABEZADO DEL DICTAMEN CON FOLIO, FECHA, IDIOMA Y FRACCIÓN */}
                <div className="print-avoid-break rounded-xl bg-[#1E3A8A] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg sm:text-xl font-bold tracking-tight">
                        Ficha de Clasificación Merceológica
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
                      DICTAMEN TÉCNICO OFICIAL — COMERCIA+
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-blue-100 font-mono">
                      <span><strong>Folio:</strong> {folioDictamen}</span>
                      {fechaEmision && <span><strong>Emisión:</strong> {fechaEmision}</span>}
                      {resultado.carpeta && (
                        <span className="font-sans"><strong>Carpeta:</strong> {resultado.carpeta}</span>
                      )}
                      {solicitante.trim() && (
                        <span className="font-sans"><strong>Solicitante:</strong> {solicitante.trim()}</span>
                      )}
                    </div>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <div className="text-2xl sm:text-3xl font-extrabold tracking-wider font-mono">
                      {resultado.fraccion}
                    </div>
                    <div className="text-[10px] uppercase tracking-widest text-blue-200">
                      FRACCIÓN ARANCELARIA
                    </div>
                  </div>
                </div>

                {/* BARRA RESUMEN DE CÓDIGOS Y NIVEL DE CONFIANZA */}
                <div className="print-avoid-break space-y-2">
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 rounded-xl bg-blue-50/80 border border-blue-100 p-3 text-center">
                    <div>
                      <div className="text-[10px] font-bold text-blue-700 uppercase">Capítulo</div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5">{resultado.capitulo}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-blue-700 uppercase">Partida</div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5">{resultado.partida}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-blue-700 uppercase">Subpartida</div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5">{resultado.subpartida}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-blue-700 uppercase">NICO</div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5">{resultado.nico}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-blue-700 uppercase">Arancel (IGI)</div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5">{resultado.arancel_igi}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-blue-700 uppercase flex items-center justify-center gap-1">
                        <span>Confianza</span>
                        <button
                          type="button"
                          onClick={() => setMostrarInfoConfianza((prev) => !prev)}
                          className="no-print text-blue-600 hover:text-blue-900 transition-colors cursor-pointer"
                          title="¿Qué significan los niveles de confianza?"
                          aria-label="Explicación de niveles de confianza"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className={`text-base font-extrabold mt-0.5 ${obtenerEstiloConfianza(resultado.nivel_confianza)}`}>
                        {resultado.nivel_confianza}
                      </div>
                    </div>
                  </div>

                  {/* GUÍA DESPLEGABLE DE NIVELES DE CONFIANZA (OCULTA EN PDF) */}
                  {mostrarInfoConfianza && (
                    <div className="no-print rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-900 uppercase text-[11px] tracking-wider flex items-center gap-1.5">
                          <Info className="w-3.5 h-3.5 text-blue-600" />
                          Guía de Niveles de Confianza del Dictamen
                        </span>
                        <button
                          type="button"
                          onClick={() => setMostrarInfoConfianza(false)}
                          className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                          title="Cerrar guía"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                        <div className="rounded-lg bg-white border border-emerald-200/80 p-2.5">
                          <span className="font-extrabold text-emerald-700">● Alto:</span>{' '}
                          La descripción o ficha técnica aporta todos los datos necesarios para encuadrar fracción y NICO exactos en la TIGIE.
                        </div>
                        <div className="rounded-lg bg-white border border-amber-200/80 p-2.5">
                          <span className="font-extrabold text-amber-600">● Medio:</span>{' '}
                          Clasificación probable, pero falta confirmar un atributo físico o técnico clave (composición, unión, voltaje, uso). Revisa las <strong>Alertas de Riesgo</strong>.
                        </div>
                        <div className="rounded-lg bg-white border border-rose-200/80 p-2.5">
                          <span className="font-extrabold text-rose-600">● Bajo:</span>{' '}
                          Información insuficiente o sin coincidencia exacta verificada; adjunta ficha técnica/foto o valida con agente aduanal antes del despacho.
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* TARJETA DE VALIDACIÓN DE CERTIFICADO DE ORIGEN (C.O.O.) */}
                {resultado.analisis_coo?.presente && (
                  <div
                    className={`print-avoid-break rounded-xl border p-4 space-y-3 ${
                      resultado.analisis_coo.estatus_validez === 'Válido' &&
                      resultado.analisis_coo.producto_cubierto
                        ? 'bg-emerald-50/70 border-emerald-200 border-l-4 border-l-emerald-600'
                        : resultado.analisis_coo.estatus_validez === 'Inválido' ||
                            !resultado.analisis_coo.producto_cubierto
                          ? 'bg-rose-50/70 border-rose-200 border-l-4 border-l-rose-600'
                          : 'bg-amber-50/70 border-amber-200 border-l-4 border-l-amber-500'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Globe className="w-4 h-4 text-emerald-700 shrink-0" />
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                          Análisis de Certificado de Origen (C.O.O.) · {resultado.analisis_coo.tratado_detectado}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            resultado.analisis_coo.estatus_validez === 'Válido'
                              ? 'bg-emerald-100 text-emerald-800'
                              : resultado.analisis_coo.estatus_validez === 'Inválido'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {resultado.analisis_coo.estatus_validez}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            resultado.analisis_coo.producto_cubierto
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {resultado.analisis_coo.producto_cubierto
                            ? 'Mercancía amparada'
                            : 'Mercancía NO amparada'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="rounded-lg bg-white/80 border border-slate-200/80 p-2.5">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">País de Origen</div>
                        <div className="font-bold text-slate-900 mt-0.5">
                          {resultado.analisis_coo.pais_origen || 'No especificado'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white/80 border border-slate-200/80 p-2.5">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Criterio</div>
                        <div className="font-bold text-slate-900 mt-0.5">
                          {resultado.analisis_coo.criterio_origen || 'No indicado'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white/80 border border-slate-200/80 p-2.5">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Vigencia</div>
                        <div className="font-bold text-slate-900 mt-0.5">
                          {resultado.analisis_coo.vigencia || 'Por verificar'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white/80 border border-slate-200/80 p-2.5">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Preferencia / DTA</div>
                        <div className="font-bold text-emerald-800 mt-0.5">
                          IGI {resultado.analisis_coo.igi_preferencial_sugerido}% ·{' '}
                          {resultado.analisis_coo.exenta_dta ? 'DTA Exento' : 'DTA Normal'}
                        </div>
                      </div>
                    </div>

                    {resultado.analisis_coo.observaciones && (
                      <p className="text-xs text-slate-700">{resultado.analisis_coo.observaciones}</p>
                    )}

                    {modoTratado !== 'general' && !mostrarSimulador && (
                      <div className="no-print flex items-center justify-between gap-2 pt-1 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Preferencia pre-cargada automáticamente en el Simulador Land Cost.
                        </span>
                        <button
                          type="button"
                          onClick={() => setMostrarSimulador(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          <Calculator className="w-3.5 h-3.5" />
                          <span>Ver ahorro en Simulador</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* SEMÁFORO PREVENTIVO DE RIESGO LEGAL (LEY ADUANERA) */}
                {resultado.riesgo_legal && (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 print:p-3 space-y-3 print:space-y-2">
                    <div className="print-avoid-break flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                          <Scale className="w-4 h-4 text-indigo-700" />
                          Semáforo Preventivo de Riesgo Legal (Ley Aduanera)
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Validación previa al despacho de las 3 principales causales de multa y embargo precautorio.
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
                                  Datos técnicos suficientes para captura de pedimento sin riesgo aparente.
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
                                  Sin permisos previos ni NOMs críticas precargadas para esta fracción.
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

                <div className="print-avoid-break grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 border-l-4 border-l-blue-600 p-4 space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                      Identificación del Producto
                    </h3>
                    <ul className="text-xs text-slate-700 space-y-1.5">
                      <li><strong>Nombre Comercial:</strong> {resultado.identificacion?.nombre_comercial}</li>
                      <li><strong>Nombre Técnico:</strong> {resultado.identificacion?.nombre_tecnico}</li>
                      <li><strong>Estructura:</strong> {resultado.identificacion?.estructura}</li>
                      <li><strong>Sistemas / Función:</strong> {resultado.identificacion?.sistemas_funcion}</li>
                    </ul>
                  </div>

                  <div className="rounded-xl border border-slate-200 border-l-4 border-l-cyan-600 p-4 space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                      Sustento Legal y Criterio
                    </h3>
                    <div className="text-xs text-slate-700 space-y-2">
                      <p><strong>Fundamento LIGIE:</strong> {resultado.sustento?.regla_nota_principal}</p>
                      <p><strong>Criterio Diferencial:</strong> {resultado.sustento?.criterio_diferencial}</p>
                    </div>
                  </div>
                </div>

                <div className="print-avoid-break rounded-xl border border-slate-200 p-4 space-y-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-100 pb-2">
                    Desglose de la LIGIE / Sistema Armonizado
                  </h3>
                  <div className="space-y-2 text-xs">
                    <div className="flex items-start gap-3">
                      <span className="px-2.5 py-1 rounded bg-blue-50 text-blue-800 font-bold w-36 shrink-0 text-center">
                        Capítulo {resultado.capitulo}
                      </span>
                      <span className="text-slate-700 pt-1">→ {resultado.desglose_ligie?.capitulo_desc}</span>
                    </div>
                    <div className="flex items-start gap-3">
                      <span className="px-2.5 py-1 rounded bg-blue-50 text-blue-800 font-bold w-36 shrink-0 text-center">
                        Partida {resultado.partida}
                      </span>
                      <span className="text-slate-700 pt-1">→ {resultado.desglose_ligie?.partida_desc}</span>
                    </div>
                    <div className="flex items-start gap-3">
                      <span className="px-2.5 py-1 rounded bg-blue-50 text-blue-800 font-bold w-36 shrink-0 text-center">
                        Subpartida {resultado.subpartida}
                      </span>
                      <span className="text-slate-700 pt-1">→ {resultado.desglose_ligie?.subpartida_desc}</span>
                    </div>
                    <div className="flex items-start gap-3">
                      <span className="px-2.5 py-1 rounded bg-blue-100 text-blue-900 font-bold w-36 shrink-0 text-center">
                        Fracción {resultado.fraccion}
                      </span>
                      <span className="text-slate-800 font-medium pt-1">
                        → <strong>NICO {resultado.nico}:</strong> {resultado.desglose_ligie?.fraccion_nico_desc}
                      </span>
                    </div>
                  </div>
                </div>

                {/* INTERRUPTOR OPCIONAL PARA EL SIMULADOR DE IMPUESTOS */}
                {!mostrarSimulador ? (
                  <div className="no-print rounded-xl border border-dashed border-blue-300 bg-blue-50/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-lg bg-blue-100 text-blue-700">
                        <Calculator className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          ¿Necesitas estimar impuestos y Land Cost?
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Activa el simulador para calcular IGI, DTA, IVA, PRV y escenarios con T-MEC / TLC.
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
                  /* MÓDULO CALCULADORA DE CONTRIBUCIONES Y LAND COST */
                  <div className="print-avoid-break rounded-xl border border-blue-200 bg-blue-50/40 p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-blue-200/80 pb-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <Calculator className="w-5 h-5 text-blue-700 shrink-0" />
                        <h3 className="text-sm font-extrabold text-blue-900 uppercase tracking-wide">
                          Simulador Financiero de Importación (Land Cost & Contribuciones)
                        </h3>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-semibold text-blue-700 bg-blue-100/80 px-2.5 py-1 rounded-full whitespace-nowrap">
                          {etiquetaRegimenSimulador}
                        </span>
                        <button
                          type="button"
                          onClick={() => setMostrarSimulador(false)}
                          className="no-print inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 px-2.5 py-1 rounded-full transition-colors cursor-pointer whitespace-nowrap"
                          title="Ocultar simulador y excluirlo del PDF"
                        >
                          <EyeOff className="w-3 h-3" />
                          <span>Quitar del dictamen</span>
                        </button>
                      </div>
                    </div>

                    {/* SELECTOR DE TRATADO COMERCIAL (T-MEC / TLC) */}
                    <div className="no-print rounded-xl bg-white border border-blue-200/80 p-3.5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5 text-blue-600" />
                          Tratado Comercial / Certificado de Origen
                        </span>
                        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={() => setModoTratado('general')}
                            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                              modoTratado === 'general'
                                ? 'bg-white text-blue-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Tarifa General
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setModoTratado('tmec');
                              setIgiPreferencial('0');
                            }}
                            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                              modoTratado === 'tmec'
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            T-MEC (Origen)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setModoTratado('otro_tlc');
                              setIgiPreferencial('0');
                            }}
                            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                              modoTratado === 'otro_tlc'
                                ? 'bg-blue-700 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Otro TLC
                          </button>
                        </div>
                      </div>

                      {modoTratado !== 'general' && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
                              <span>IGI Preferencial (%):</span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.5"
                                value={igiPreferencial}
                                onChange={(e) => setIgiPreferencial(e.target.value)}
                                className="w-20 rounded-md bg-slate-50 border border-slate-300 px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:bg-white focus:border-blue-600 outline-none"
                              />
                            </label>

                            {modoTratado === 'tmec' ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold">
                                DTA Exento ($0.00) por Art. 49 LFD / T-MEC
                              </span>
                            ) : (
                              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={exentarDtaOtroTlc}
                                  onChange={(e) => setExentarDtaOtroTlc(e.target.checked)}
                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                />
                                <span>Exentar DTA (ej. TLCUEM, Chile, Colombia)</span>
                              </label>
                            )}
                          </div>

                          {ahorroTratadoExacto > 0 && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold whitespace-nowrap">
                              <span>Ahorro estimado:</span>
                              <span className="font-mono">$ {formatExacto(ahorroTratadoExacto)} MXN</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Inputs de la Calculadora alineados en altura */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                      <div className="flex flex-col">
                        <div className="min-h-[24px] flex items-center mb-1.5">
                          <label className="block text-[10px] sm:text-[11px] font-bold text-slate-700 uppercase whitespace-nowrap">
                            Valor Comercial (VC USD)
                          </label>
                        </div>
                        <input
                          type="number"
                          value={valorComercial}
                          onChange={(e) => setValorComercial(e.target.value)}
                          className="w-full rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-blue-600 outline-none"
                        />
                      </div>
                      <div className="flex flex-col">
                        <div className="min-h-[24px] flex items-center mb-1.5">
                          <label className="block text-[10px] sm:text-[11px] font-bold text-slate-700 uppercase whitespace-nowrap">
                            Incrementables (Art. 65 LA)
                          </label>
                        </div>
                        <input
                          type="number"
                          value={incrementables}
                          onChange={(e) => setIncrementables(e.target.value)}
                          className="w-full rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-blue-600 outline-none"
                        />
                      </div>
                      <div className="flex flex-col">
                        <div className="min-h-[24px] flex items-center justify-between gap-1 mb-1.5">
                          <label className="block text-[10px] sm:text-[11px] font-bold text-slate-700 uppercase whitespace-nowrap">
                            Tipo de Cambio DOF (MXN)
                          </label>
                          <button
                            type="button"
                            onClick={handleSincronizarDof}
                            disabled={sincronizandoDof}
                            className="no-print inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:text-blue-900 bg-blue-100/70 hover:bg-blue-100 px-2 py-0.5 rounded transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            title="Sincronizar tipo de cambio y guardar en Supabase"
                          >
                            <RefreshCw className={`w-3 h-3 ${sincronizandoDof ? 'animate-spin' : ''}`} />
                            <span>{sincronizandoDof ? 'Sync...' : 'Sincronizar'}</span>
                          </button>
                        </div>
                        <input
                          type="number"
                          step="0.0001"
                          value={tipoCambio}
                          onChange={(e) => setTipoCambio(e.target.value)}
                          className="w-full rounded-lg bg-white border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-blue-600 outline-none"
                        />
                        {mensajeDof && (
                          <p className="no-print text-[10px] font-medium text-blue-700 mt-1">{mensajeDof}</p>
                        )}
                      </div>
                    </div>

                    {/* Resultados de Valor en Aduana */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="rounded-lg bg-white p-3 border border-blue-200">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Valor en Aduana (USD)</div>
                        <div className="text-sm font-mono font-extrabold text-blue-900 mt-0.5 whitespace-nowrap">
                          $ {formatExacto(vaUSD)} USD
                        </div>
                      </div>
                      <div className="rounded-lg bg-white p-3 border border-blue-200">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Valor en Aduana Base Gravable (MXN)</div>
                        <div className="text-sm font-mono font-extrabold text-blue-900 mt-0.5">
                          <span className="whitespace-nowrap">$ {formatExacto(vaMXNExacto)} MXN</span>{' '}
                          <span className="text-xs font-normal text-slate-500 whitespace-nowrap">
                            (Pedimento: ${formatEntero(vaMXNPedimento)})
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Tabla de Impuestos y Contribuciones */}
                    <div className="overflow-x-auto pt-1">
                      <table className="w-full text-left text-xs bg-white rounded-lg border border-blue-200 overflow-hidden">
                        <thead className="bg-blue-900 text-white uppercase text-[10px]">
                          <tr>
                            <th className="p-2.5">Concepto Tributario</th>
                            <th className="p-2.5">Base / Tasa Aplicada</th>
                            <th className="p-2.5 text-right whitespace-nowrap">Monto Exacto (MXN)</th>
                            <th className="p-2.5 text-right whitespace-nowrap">Monto Pedimento (MXN)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono text-[11px] leading-normal">
                          <tr>
                            <td className="p-2.5 font-sans font-bold text-slate-900 align-middle">IGI (Impuesto General de Importación)</td>
                            <td className="p-2.5 text-slate-600 align-middle whitespace-nowrap">{etiquetaTasaIgiTabla}</td>
                            <td className="p-2.5 text-right align-middle whitespace-nowrap">$ {formatExacto(igiExacto)}</td>
                            <td className="p-2.5 text-right align-middle whitespace-nowrap font-bold">$ {formatPedimento(igiPedimento)}</td>
                          </tr>
                          <tr>
                            <td className="p-2.5 font-sans font-bold text-slate-900 align-middle">DTA (Derecho de Trámite Aduanero)</td>
                            <td className="p-2.5 text-slate-600 align-middle whitespace-nowrap">
                              {dtaExentoPorTratado
                                ? `Exento por ${modoTratado === 'tmec' ? 'T-MEC' : 'TLC'} (Art. 49 LFD)`
                                : '8 al millar (Art. 49 LFD)'}
                            </td>
                            <td className="p-2.5 text-right align-middle whitespace-nowrap">$ {formatExacto(dtaExacto)}</td>
                            <td className="p-2.5 text-right align-middle whitespace-nowrap font-bold">$ {formatPedimento(dtaPedimento)}</td>
                          </tr>
                          <tr>
                            <td className="p-2.5 font-sans font-bold text-slate-900 align-middle">IVA (Impuesto al Valor Agregado)</td>
                            <td className="p-2.5 text-slate-600 align-middle whitespace-nowrap">
                              {tasaIvaAplicada === 0 ? '0% (Tasa 0 / Exento)' : `${(tasaIvaAplicada * 100).toFixed(0)}%`} sobre Base (${formatEntero(baseIvaExacta)})
                            </td>
                            <td className="p-2.5 text-right align-middle whitespace-nowrap">$ {formatExacto(ivaExacto)}</td>
                            <td className="p-2.5 text-right align-middle whitespace-nowrap font-bold">$ {formatPedimento(ivaPedimento)}</td>
                          </tr>
                          <tr>
                            <td className="p-2.5 font-sans font-bold text-slate-900 align-middle">PRV (Prevalidación)</td>
                            <td className="p-2.5 text-slate-600 align-middle whitespace-nowrap">Cuota Fija (Art. 16-A LA)</td>
                            <td className="p-2.5 text-right align-middle whitespace-nowrap">$ {formatExacto(prvFijo)}</td>
                            <td className="p-2.5 text-right align-middle whitespace-nowrap font-bold">$ {formatPedimento(prvFijo)}</td>
                          </tr>
                        </tbody>
                        <tfoot className="bg-blue-50 font-mono text-xs font-bold text-blue-950 border-t border-blue-200">
                          <tr>
                            <td colSpan={2} className="p-3 font-sans uppercase align-middle">
                              Total de Contribuciones a Pagar en Aduana
                            </td>
                            <td className="p-3 text-right align-middle whitespace-nowrap">$ {formatExacto(totalExacto)} MXN</td>
                            <td className="p-3 text-right align-middle whitespace-nowrap text-blue-700">$ {formatPedimento(totalPedimento)} MXN</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {modoTratado !== 'general' && (
                      <p className="text-[10px] text-slate-500">
                        * Simulación sujeta a contar con certificación de origen válida y cumplimiento de regla de origen específica del tratado aplicable.
                      </p>
                    )}
                  </div>
                )}

                <div className="print-avoid-break grid grid-cols-1 md:grid-cols-3 gap-3">
                  {resultado.noms_aplicables?.map((nom: any, idx: number) => (
                    <div key={idx} className="rounded-xl border border-slate-200 p-3.5 space-y-1.5">
                      <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                        {nom.norma}
                      </span>
                      <p className="text-xs text-slate-700">{nom.detalle}</p>
                    </div>
                  ))}
                  <div className="rounded-xl border border-slate-200 p-3.5 space-y-1.5">
                    <span className="inline-block px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-bold">
                      IMPUESTOS Y UNIDAD
                    </span>
                    <p className="text-xs text-slate-700">
                      <strong>IGI:</strong> {resultado.arancel_igi}. <strong>IVA:</strong> {etiquetaIva}. <strong>Unidad:</strong> {resultado.unidad_medida || 'Pza'}.
                    </p>
                  </div>
                </div>

                {alertasRiesgo.length > 0 && (
                  <div className="print-avoid-break rounded-xl bg-amber-50 border border-amber-200 border-l-4 border-l-amber-500 p-4 space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      Alertas de Riesgo y Validaciones Pendientes
                    </h3>
                    <ul className="list-disc list-inside text-xs text-amber-900/90 space-y-1">
                      {alertasRiesgo.map((alerta, idx) => (
                        <li key={idx}>{alerta}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="print-avoid-break rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                    Documentos para la Carpeta de Agente Aduanal
                  </h3>
                  <ul className="list-disc list-inside text-xs text-slate-700 space-y-1">
                    {resultado.documentos_carpeta?.map((doc: string, idx: number) => (
                      <li key={idx}>{doc}</li>
                    ))}
                  </ul>
                </div>

                <div className="no-print flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={imprimirDictamen}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-cyan-400" />
                    <span>Descargar / Imprimir Ficha PDF</span>
                  </button>
                </div>
              </section>
            )}

            {/* HISTORIAL RECIENTE CON BUSCADOR Y CARPETAS */}
            <section className="no-print rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-blue-600" />
                  <h2 className="text-sm font-extrabold text-slate-900">Mi Historial de Clasificaciones</h2>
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
                    placeholder="Buscar por fracción, producto o carpeta..."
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
                <p className="text-xs text-slate-500">Aún no tienes dictámenes registrados con esta cuenta.</p>
              ) : historialFiltrado.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No se encontraron dictámenes con ese filtro.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {historialFiltrado.map((item) => {
                    const esFactura =
                      item.noms_aplicables?.tipo_dictamen === 'factura_multipartida' ||
                      item.fraccion === 'FACTURA';

                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (editandoCarpetaId === item.id) return;
                          if (item.noms_aplicables) {
                            if (esFactura) {
                              setModoClasificador('factura');
                              setResultadoFacturaHistorial({
                                ...item.noms_aplicables,
                                id: item.id,
                                carpeta: item.carpeta || null,
                              });
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            } else {
                              setModoClasificador('producto');
                              setResultado({
                                ...item.noms_aplicables,
                                id: item.id,
                                carpeta: item.carpeta || null,
                              });
                              setFolioDictamen(generarFolio(item.id));
                              setFechaEmision(formatearFechaActual());
                              aplicarTratadoDesdeDictamen(item.noms_aplicables);
                            }
                          }
                        }}
                        className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 px-3 rounded-xl transition-colors cursor-pointer"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`font-mono text-sm font-extrabold ${
                                esFactura ? 'text-indigo-700' : 'text-blue-700'
                              }`}
                            >
                              {esFactura ? 'FACTURA' : item.fraccion}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                esFactura
                                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {esFactura ? 'Multi-partida' : `NICO: ${item.nico}`}
                            </span>

                            {item.noms_aplicables?.analisis_coo?.tratado_detectado &&
                              item.noms_aplicables.analisis_coo.tratado_detectado !== 'No adjunto' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                                  <Globe className="w-3 h-3" />
                                  {item.noms_aplicables.analisis_coo.tratado_detectado}
                                </span>
                              )}

                            {item.carpeta && editandoCarpetaId !== item.id && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                                <Folder className="w-3 h-3" />
                                {item.carpeta}
                              </span>
                            )}

                            {item.archivo_adjunto && (
                              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-medium flex items-center gap-1">
                                <FileText className="w-3 h-3" />
                                {item.archivo_adjunto}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 truncate">{item.descripcion_usuario}</p>
                        </div>

                        <div
                          className="flex items-center justify-between sm:justify-end gap-3 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {editandoCarpetaId === item.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                list="carpetas-sugeridas"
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
                            <div className="text-xs font-bold text-slate-800">
                              {esFactura ? item.arancel_igi : `IGI: ${item.arancel_igi}`}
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
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}