import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';
import * as XLSX from 'xlsx';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

const MODELOS = Array.from(
  new Set([
    process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ])
);

const esperar = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Capítulos TIGIE con alta incidencia de Cuotas Compensatorias (ej. China / Asia)
const CAPITULOS_CUOTA_COMPENSATORIA = new Set([
  '52', '54', '55', '58', '60', '61', '62', '63', '64', // Textiles, confección y calzado
  '69', '70', // Cerámica y vidrio
  '72', '73', '76', // Acero, hierro y aluminio
  '83', '87', '95', // Herrajes, bicicletas y juguetes
]);

interface PerfilUsuario {
  id: string;
  email: string | null;
  plan: string;
  limite_consultas: number;
  consultas_usadas: number;
}

interface FilaTigie {
  fraccion: string;
  nico: string;
  descripcion: string;
  arancel_importacion: number | null;
  arancel_texto?: string | null;
  unidad_medida: string;
  regulaciones_nom?: Array<{
    tipo_regulacion?: string;
    norma_referencia?: string;
    descripcion_cumplimiento?: string;
  }>;
}

type NivelRiesgo = 'Verde' | 'Amarillo' | 'Rojo';

function normalizarNivel(valor: any): NivelRiesgo {
  const txt = String(valor || '').toLowerCase();
  if (txt.includes('rojo') || txt.includes('alto') || txt.includes('crit')) return 'Rojo';
  if (txt.includes('amarill') || txt.includes('medi') || txt.includes('adv')) return 'Amarillo';
  return 'Verde';
}

function elevarNivel(actual: NivelRiesgo, minimo: NivelRiesgo): NivelRiesgo {
  const peso: Record<NivelRiesgo, number> = { Verde: 0, Amarillo: 1, Rojo: 2 };
  return peso[minimo] > peso[actual] ? minimo : actual;
}

async function obtenerUsuarioAutenticado(request: Request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

async function obtenerOCrearPerfil(userId: string, email?: string | null): Promise<PerfilUsuario> {
  const { data: existente } = await supabase
    .from('perfiles_usuario')
    .select('id, email, plan, limite_consultas, consultas_usadas')
    .eq('id', userId)
    .maybeSingle();

  if (existente) return existente as PerfilUsuario;

  const nuevoPerfil = {
    id: userId,
    email: email || null,
    plan: 'free',
    limite_consultas: 10,
    consultas_usadas: 0,
  };

  await supabase.from('perfiles_usuario').insert(nuevoPerfil);
  return nuevoPerfil;
}

async function llamarGeminiJSON(contents: any[], systemInstruction: string): Promise<any> {
  let response = null;
  let ultimoError: any = null;

  for (const modelo of MODELOS) {
    for (let intento = 1; intento <= 2; intento++) {
      try {
        response = await ai.models.generateContent({
          model: modelo,
          contents,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        });
        if (response?.text) break;
      } catch (err: any) {
        ultimoError = err;
        if (err?.status === 503 || err?.message?.includes('high demand') || err?.status === 404) {
          await esperar(2000);
        } else {
          break;
        }
      }
    }
    if (response?.text) break;
  }

  if (!response?.text) {
    throw ultimoError || new Error('Los modelos no respondieron tras los reintentos.');
  }

  return JSON.parse(response.text);
}

function formatearFraccion(f8: string) {
  const d = f8.replace(/\D/g, '').padStart(8, '0').slice(0, 8);
  return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`;
}

function formatearIgiOficial(fila: FilaTigie): string {
  if (fila.arancel_texto && fila.arancel_texto.trim() !== '') {
    return fila.arancel_texto.trim();
  }
  const num = Number(fila.arancel_importacion ?? 0);
  if (Number.isNaN(num) || num === 0) return 'Exento (0%)';
  return `${num}%`;
}

function aNumero(valor: any): number {
  if (typeof valor === 'number' && !Number.isNaN(valor)) return valor;
  if (typeof valor === 'string') {
    const limpio = valor.replace(/[^0-9.-]/g, '');
    const num = parseFloat(limpio);
    return Number.isNaN(num) ? 0 : num;
  }
  return 0;
}

function esArchivoExcelOCsv(file: File): boolean {
  const nombre = file.name.toLowerCase();
  const tipo = (file.type || '').toLowerCase();
  return (
    nombre.endsWith('.xlsx') ||
    nombre.endsWith('.xls') ||
    nombre.endsWith('.csv') ||
    tipo.includes('spreadsheetml') ||
    tipo.includes('ms-excel') ||
    tipo === 'text/csv'
  );
}

function extraerTextoExcel(buffer: Buffer, nombreArchivo: string): string {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const partes: string[] = [`ARCHIVO EXCEL/CSV DE FACTURA COMERCIAL (${nombreArchivo}):`];

  for (const sheetName of workbook.SheetNames.slice(0, 5)) {
    const hoja = workbook.Sheets[sheetName];
    if (!hoja) continue;
    const csv = XLSX.utils.sheet_to_csv(hoja, { blankrows: false });
    if (csv.trim()) {
      partes.push(`--- Hoja: ${sheetName} ---\n${csv.slice(0, 25000)}`);
    }
  }

  return partes.join('\n\n');
}

export async function GET(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const { data, error } = await supabase
      .from('historial_auditorias')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    return NextResponse.json({ historial: data || [] });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const body = await request.json();
    const id = body?.id;
    const carpetaLimpia = typeof body?.carpeta === 'string' ? body.carpeta.trim().slice(0, 60) : '';

    if (!id) {
      return NextResponse.json({ error: 'Falta el ID de la auditoría.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('historial_auditorias')
      .update({ carpeta: carpetaLimpia || null })
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;
    return NextResponse.json({ ok: true, id, carpeta: carpetaLimpia || null });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'No se pudo actualizar la carpeta.' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Falta el ID de la auditoría a eliminar.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('historial_auditorias')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;
    return NextResponse.json({ ok: true, id });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo eliminar la auditoría.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Debes iniciar sesión para auditar pedimentos.' },
        { status: 401 }
      );
    }

    const perfil = await obtenerOCrearPerfil(user.id, user.email);
    const esAdmin = perfil.plan === 'admin';

    if (!esAdmin && perfil.consultas_usadas >= perfil.limite_consultas) {
      return NextResponse.json(
        {
          error: `Has alcanzado tu límite de ${perfil.limite_consultas} consultas disponibles en tu plan actual.`,
        },
        { status: 403 }
      );
    }

    const formData = await request.formData();
    const archivoPedimento = formData.get('pedimento') as File | null;

    // Aceptar múltiples facturas ('facturas') y mantener compatibilidad con campo único ('factura')
    const facturasMulti = formData.getAll('facturas');
    const facturaUnica = formData.get('factura');
    const archivosFactura: File[] = [...facturasMulti, ...(facturaUnica ? [facturaUnica] : [])].filter(
      (f): f is File => f instanceof File && f.size > 0
    );

    const carpetaRaw = (formData.get('carpeta') as string) || '';
    const carpetaLimpia = carpetaRaw.trim().slice(0, 60) || null;

    if (!archivoPedimento || archivoPedimento.size === 0) {
      return NextResponse.json(
        { error: 'Por favor adjunta el archivo del pedimento (PDF o imagen).' },
        { status: 400 }
      );
    }

    const pesoFacturas = archivosFactura.reduce((acc, f) => acc + f.size, 0);
    const pesoTotal = archivoPedimento.size + pesoFacturas;
    if (pesoTotal > 4.2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Los archivos exceden 4 MB en conjunto. Comprime los PDF o sube menos facturas a la vez.' },
        { status: 413 }
      );
    }

    const pedimentoBuffer = Buffer.from(await archivoPedimento.arrayBuffer());
    const contenidos: any[] = [
      {
        inlineData: {
          data: pedimentoBuffer.toString('base64'),
          mimeType: archivoPedimento.type || 'application/pdf',
        },
      },
    ];

    const tieneFactura = archivosFactura.length > 0;
    for (const archivoFactura of archivosFactura) {
      const facturaBuffer = Buffer.from(await archivoFactura.arrayBuffer());

      if (esArchivoExcelOCsv(archivoFactura)) {
        const textoExcel = extraerTextoExcel(facturaBuffer, archivoFactura.name);
        contenidos.push(textoExcel);
      } else {
        contenidos.push({
          inlineData: {
            data: facturaBuffer.toString('base64'),
            mimeType: archivoFactura.type || 'application/pdf',
          },
        });
      }
    }

    const nombresFacturas = archivosFactura.map((f) => f.name).join(', ');

    const promptUsuario = tieneFactura
      ? `Analiza el PEDIMENTO adjunto (primer archivo) y haz un cruce exhaustivo contra las ${archivosFactura.length} FACTURA(S) COMERCIAL(ES) / COVE adjunta(s) (${nombresFacturas}). Compara de forma consolidada: 1) Números de factura/COVE y proveedor/importador, 2) Incoterm y moneda, 3) Suma de valores comerciales vs. Valor en Aduana e incrementables, 4) Partidas, SKUs, cantidades y unidades de medida. Evalúa también el bloque "riesgo_legal" (Datos Inexactos Anexo 19, Omisión de Contribuciones/Cuotas Compensatorias e Incumplimiento de RRNAs/PAMA) y genera el checklist de expediente.`
      : 'Analiza el PEDIMENTO adjunto. Extrae sus datos principales, partidas y contribuciones, evalúa el bloque "riesgo_legal" (Datos Inexactos Anexo 19, Omisión de Contribuciones/Cuotas Compensatorias e Incumplimiento de RRNAs/PAMA) y genera el checklist de expediente electrónico (Art. 59 LA).';

    contenidos.push(promptUsuario);

    const systemInstruction = `
Eres un Auditor Senior de Comercio Exterior y Glosa Preventiva de Pedimentos en México (Ley Aduanera, Anexo 19 y Anexo 22 RGCE, Art. 59, 65, 151, 176, 178, 184 y 185 LA).

Tu misión es extraer fielmente los datos del pedimento adjunto (y compararlo contra la(s) factura(s) comercial(es) si fueron adjuntadas) para entregar una auditoría preventiva clara, ejecutiva y sin inventar cifras.

REGLAS ESTRICTAS:
1. Si un campo no es legible o no aparece en el documento, coloca null o "No visible" — NUNCA inventes números ni RFCs.
2. Extrae hasta las 15 partidas principales del pedimento. En cada fracción devuelve 8 dígitos (XXXX.XX.XX) y el NICO de 2 dígitos.
3. En "hallazgos" clasifica cada observación por severidad:
  - "Critico": Errores graves que detonan multa o PAMA (discrepancia real de valor/incoterm/cantidad/SKU contra factura, fracción inválida, omisión de permiso/NOM evidente, omisión de impuestos/cuota compensatoria, falta de e-documents obligatorios).
  - "Advertencia": Riesgos de dato inexacto (Art. 184-III LA / Anexo 19) o campos por validar (incrementables en cero con EXW/FOB, falta de MVE, identificadores por confirmar).
  - "OK": Puntos importantes bien capturados y consistentes.
3.1. EXENCIÓN DE DTA POR TRATADOS (Regla 5.1.4 RGCE / Art. 49 LFD): Si las partidas declaran identificador "TL" con país de origen de un tratado que exenta DTA (T-MEC: USA/CAN, TLCUEM, Chile, Colombia, Costa Rica, El Salvador, Guatemala, Honduras, Nicaragua, Israel o Panamá), el DTA en $0.00 NO es omisión de contribuciones. Clasifícalo como "OK".
4. CRUCE PEDIMENTO VS. FACTURAS COMERCIALES (cuando se adjuntan 1 o más facturas):
  - Pon "cruce_factura.realizado": true.
  - Si hay varias facturas, súmalas y valida el total consolidado contra el pedimento y sus COVEs.
  - En "cruce_factura.diferencias_detectadas" lista ÚNICAMENTE discrepancias o errores reales. Si todo coincide correctamente, deja "diferencias_detectadas": [] (arreglo vacío; NO pongas confirmaciones positivas aquí).
5. SEMÁFORO DE RIESGO LEGAL ("riesgo_legal") — Evalúa las 3 causales de multa de la Ley Aduanera:
  - "datos_inexactos" (Art. 184 fr. III, Art. 185 fr. II LA y Anexo 19 RGCE): Nivel Verde si no hay errores de captura/Anexo 19 (multa = 0); Amarillo si hay datos incompletos o por validar; Rojo SOLO si hay error comprobado en clave, UMT, valor, país, RFC o cruce vs. factura (multa orientativa base: $2,330 MXN).
  - "omision_contribuciones_cc" (Art. 176 fr. I y Art. 178 fr. I LA): Evalúa subvaluación, incrementables omitidos, tasa IGI/IVA mal aplicada o posible omisión de Cuotas Compensatorias. Multa orientativa: 130% de la contribución omitida estimada en MXN (0 si es Verde o no hay omisión cuantificable).
  - "incumplimiento_rrnas" (Art. 176 fr. II, Art. 178 fr. IV y Art. 151 fr. II LA): Evalúa omisión de NOMs, permisos previos, COFEPRIS, SEMARNAT, padrones o avisos automáticos. Marca "riesgo_pama": true solo si falta una RRNA no comercial/permiso obligatorio. Multa orientativa: 2% del valor comercial si es NOM de información comercial; 70% del valor comercial si es permiso/RRNA crítica (0 si es Verde).
6. En "checklist_expediente" evalúa los documentos clave del Art. 59 LA (Pedimento, Factura(s)/COVE, Documento de Transporte, MVE, Certificado de Origen si aplica, NOMs/RRNAs, Comprobante de pago).
7. Responde ÚNICAMENTE con JSON válido con esta estructura exacta (sin markdown):
{
  "resumen_ejecutivo": "Diagnóstico general en 2 o 3 líneas sobre la salud del pedimento.",
  "estatus_general": "Aprobado | Con Observaciones | Riesgo Alto",
  "calificacion_cumplimiento": 85,
  "encabezado": {
    "numero_pedimento": "XX XX XXXX XXXXXXX",
    "tipo_operacion": "IMP | EXP",
    "clave_pedimento": "A1",
    "regimen": "IMD",
    "aduana_seccion": "Código y nombre si aparece",
    "fecha_entrada_pago": "DD/MM/AAAA",
    "tipo_cambio": 19.5000,
    "rfc_importador": "RFC",
    "razon_social": "Nombre o razón social",
    "incoterm": "FOB | CIF | EXW | DAP | etc.",
    "moneda_factura": "USD",
    "valor_dolares": 10000,
    "valor_aduana": 195000,
    "valor_comercial_mxn": 180000,
    "fletes": 0,
    "seguros": 0,
    "embalajes": 0,
    "otros_incrementables": 0,
    "peso_bruto_kg": 0,
    "cove_declarado": "COVE... o No visible",
    "edocument_mve": "e-document o No visible"
  },
  "contribuciones_declaradas": {
    "igi": 0,
    "dta": 0,
    "iva": 0,
    "prv": 0,
    "otros": 0,
    "total_efectivo": 0
  },
  "partidas": [
    {
      "secuencia": 1,
      "fraccion": "XXXX.XX.XX",
      "nico": "00",
      "descripcion": "Descripción breve en pedimento",
      "pais_origen": "USA / CHN / etc.",
      "pais_vendedor": "USA / CHN / etc.",
      "valor_aduana": 0,
      "cantidad_umt": 0,
      "umt": "Pza / Kg / Par",
      "igi_tasa_declarada": "0% / 15% / etc.",
      "iva_tasa_declarada": "16% / 0%",
      "identificadores": ["TL", "EN", "etc."]
    }
  ],
  "cruce_factura": {
    "realizado": false,
    "coincide_valor": null,
    "coincide_incoterm": null,
    "coincide_moneda": null,
    "diferencias_detectadas": []
  },
  "riesgo_legal": {
    "datos_inexactos": {
      "nivel": "Verde | Amarillo | Rojo",
      "hallazgos_clave": [],
      "fundamento": "Art. 184 fr. III, Art. 185 fr. II LA y Anexo 19 RGCE",
      "multa_estimada_mxn": 0,
      "nota_calculo": ""
    },
    "omision_contribuciones_cc": {
      "nivel": "Verde | Amarillo | Rojo",
      "aplica_cuota_compensatoria_posible": false,
      "hallazgos_clave": [],
      "fundamento": "Art. 176 fr. I y Art. 178 fr. I LA (130% a 150%)",
      "contribucion_omitida_estimada_mxn": 0,
      "multa_estimada_mxn": 0,
      "nota_calculo": ""
    },
    "incumplimiento_rrnas": {
      "nivel": "Verde | Amarillo | Rojo",
      "riesgo_pama": false,
      "hallazgos_clave": [],
      "fundamento": "Art. 176 fr. II, Art. 178 fr. IV y Art. 151 fr. II LA",
      "multa_estimada_mxn": 0,
      "nota_calculo": ""
    },
    "multa_total_evitada_mxn": 0
  },
  "hallazgos": [
    {
      "severidad": "Critico | Advertencia | OK",
      "categoria": "Valoración | Fracción | Contribuciones | Documentación | Anexo 22 | RRNAs",
      "titulo": "Título corto del hallazgo",
      "detalle": "Explicación concreta del error o validación.",
      "fundamento": "Ej. Art. 65 LA / Art. 184 fr. III LA / Anexo 22 RGCE"
    }
  ],
  "checklist_expediente": [
    {
      "documento": "Nombre del documento obligatorio",
      "estado": "Presente | Por Verificar | Faltante",
      "referencia_detectada": "Número de COVE, e-document, guía o 'Sin referencia'",
      "nota": "Acción recomendada para el expediente Art. 59 LA"
    }
  ]
}
`;

    const auditoria = await llamarGeminiJSON(contenidos, systemInstruction);

    // =========================================================================
    // VALIDACIÓN DETERMINÍSTICA EN SUPABASE (0 TOKENS): TIGIE 2026 + MATEMÁTICA
    // =========================================================================
    const partidasRaw = Array.isArray(auditoria?.partidas) ? auditoria.partidas : [];
    const fracciones8Unicas: string[] = Array.from(
      new Set<string>(
        partidasRaw
          .map((p: any) => String(p?.fraccion || '').replace(/\D/g, '').slice(0, 8))
          .filter((f: string) => f.length === 8)
      )
    );

    const mapaTigie = new Map<string, FilaTigie[]>();
    if (fracciones8Unicas.length > 0) {
      const { data: filasTigie } = await supabase
        .from('tigie_catalogo')
        .select(`
          fraccion,
          nico,
          descripcion,
          arancel_importacion,
          arancel_texto,
          unidad_medida,
          regulaciones_nom (
            tipo_regulacion,
            norma_referencia,
            descripcion_cumplimiento
          )
        `)
        .in('fraccion', fracciones8Unicas);

      if (filasTigie) {
        for (const fila of filasTigie as FilaTigie[]) {
          const lista = mapaTigie.get(fila.fraccion) || [];
          lista.push(fila);
          mapaTigie.set(fila.fraccion, lista);
        }
      }
    }

    const hallazgosSistema: any[] = [];
    let tieneFraccionInvalida = false;
    const partidasConNomSinIdentificador: string[] = [];
    const partidasSensiblesCC: string[] = [];

    const partidasVerificadas = partidasRaw.map((p: any, idx: number) => {
      const f8 = String(p?.fraccion || '').replace(/\D/g, '').slice(0, 8);
      const n2 = String(p?.nico || '00').replace(/\D/g, '').slice(-2).padStart(2, '0');
      const n10 = `${f8}${n2}`;
      const capitulo = f8.slice(0, 2);
      const paisOrigen = String(p?.pais_origen || '').toUpperCase().trim();
      const identificadores = Array.isArray(p?.identificadores)
        ? p.identificadores.map((id: any) => String(id || '').toUpperCase().trim())
        : [];

      const candidatos = mapaTigie.get(f8) || [];
      const exacto = candidatos.find((c) => c.nico === n10) || candidatos[0];

      if (!exacto && f8.length === 8) {
        tieneFraccionInvalida = true;
        hallazgosSistema.push({
          severidad: 'Critico',
          categoria: 'Fracción',
          titulo: `Partida ${p?.secuencia || idx + 1}: Fracción ${formatearFraccion(f8)} no encontrada en TIGIE 2026`,
          detalle: 'La fracción capturada en el pedimento no coincide con el catálogo TIGIE 2026 vigente en Supabase. Verifica si es una fracción derogada o error de captura.',
          fundamento: 'LIGIE 2026 / Art. 184 fr. III LA',
        });
      }

      const nomsOficiales = exacto
        ? ((exacto.regulaciones_nom || []).map((n) => n.norma_referencia).filter(Boolean) as string[])
        : [];

      const tieneIdNom = identificadores.some((id: string) =>
        ['EN', 'ENOM', 'NM', 'PB', 'XP', 'C1', 'C2'].includes(id)
      );
      if (nomsOficiales.length > 0 && !tieneIdNom) {
        partidasConNomSinIdentificador.push(
          `Partida ${p?.secuencia || idx + 1} (${formatearFraccion(f8)}): verificar ${nomsOficiales.slice(0, 2).join(', ')}`
        );
      }

      if (
        (paisOrigen === 'CHN' || paisOrigen === 'CN' || paisOrigen.includes('CHINA')) &&
        CAPITULOS_CUOTA_COMPENSATORIA.has(capitulo)
      ) {
        partidasSensiblesCC.push(
          `Partida ${p?.secuencia || idx + 1} (${formatearFraccion(f8)}, origen ${paisOrigen}): validar si existe Cuota Compensatoria vigente en DOF.`
        );
      }

      return {
        ...p,
        fraccion: f8.length === 8 ? formatearFraccion(f8) : p?.fraccion || 'No visible',
        nico: n2,
        verificacion_tigie: exacto
          ? {
              existe: true,
              igi_oficial: formatearIgiOficial(exacto),
              umt_oficial: exacto.unidad_medida,
              descripcion_oficial: exacto.descripcion,
              noms_oficiales: nomsOficiales,
            }
          : {
              existe: false,
              igi_oficial: 'No encontrada',
              umt_oficial: '-',
              descripcion_oficial: '',
              noms_oficiales: [],
            },
      };
    });

    // Validación matemática rápida de Valor en Aduana e Incrementables
    const enc = auditoria?.encabezado || {};
    const valorDolares = aNumero(enc.valor_dolares);
    const tipoCambio = aNumero(enc.tipo_cambio);
    const valorAduana = aNumero(enc.valor_aduana);
    const valorComercialMxn = aNumero(enc.valor_comercial_mxn) || valorAduana;
    const sumaIncrementables =
      aNumero(enc.fletes) +
      aNumero(enc.seguros) +
      aNumero(enc.embalajes) +
      aNumero(enc.otros_incrementables);
    const incoterm = String(enc.incoterm || '').toUpperCase().trim();

    let alertaIncrementablesCero = false;
    let alertaDiferenciaVA = false;

    if (['EXW', 'FCA', 'FOB'].includes(incoterm) && sumaIncrementables === 0 && valorAduana > 0) {
      alertaIncrementablesCero = true;
      hallazgosSistema.push({
        severidad: 'Advertencia',
        categoria: 'Valoración',
        titulo: `Incoterm ${incoterm} con incrementables en $0`,
        detalle: `El pedimento declara Incoterm ${incoterm} pero no registra fletes ni seguros como incrementables. Confirma si los gastos hasta puerto/frontera mexicana debieron sumarse al Valor en Aduana.`,
        fundamento: 'Art. 65 Ley Aduanera',
      });
    }

    if (valorDolares > 0 && tipoCambio > 0 && valorAduana > 0) {
      const estimadoSinInc = valorDolares * tipoCambio;
      const estimadoConInc = estimadoSinInc + sumaIncrementables;
      const diffMin = Math.min(
        Math.abs(valorAduana - estimadoSinInc),
        Math.abs(valorAduana - estimadoConInc)
      );
      if (diffMin > Math.max(500, valorAduana * 0.03)) {
        alertaDiferenciaVA = true;
        hallazgosSistema.push({
          severidad: 'Advertencia',
          categoria: 'Valoración',
          titulo: 'Diferencia aritmética en Valor en Aduana',
          detalle: `Valor Dólares ($${valorDolares.toLocaleString('en-US')}) × TC (${tipoCambio}) + incrementables no cuadra de forma directa con el Valor en Aduana declarado ($${valorAduana.toLocaleString('en-US')} MXN). Revisa moneda de incrementables o factor de moneda.`,
          fundamento: 'Art. 64 y 65 LA / Anexo 22',
        });
      }
    }

    const hallazgosCombinados = [
      ...hallazgosSistema,
      ...(Array.isArray(auditoria?.hallazgos) ? auditoria.hallazgos : []),
    ];

    const cruceFacturaNormalizado = tieneFactura
      ? {
          realizado: true,
          coincide_valor: auditoria?.cruce_factura?.coincide_valor ?? null,
          coincide_incoterm: auditoria?.cruce_factura?.coincide_incoterm ?? null,
          coincide_moneda: auditoria?.cruce_factura?.coincide_moneda ?? null,
          diferencias_detectadas: Array.isArray(auditoria?.cruce_factura?.diferencias_detectadas)
            ? auditoria.cruce_factura.diferencias_detectadas
            : [],
        }
      : {
          realizado: false,
          coincide_valor: null,
          coincide_incoterm: null,
          coincide_moneda: null,
          diferencias_detectadas: [],
        };

    // =========================================================================
    // NORMALIZACIÓN Y REFUERZO DETERMINÍSTICO DEL SEMÁFORO DE RIESGO LEGAL
    // =========================================================================
    const rlRaw = auditoria?.riesgo_legal || {};

    // 1) Datos Inexactos (Anexo 19 RGCE / Art. 184 fr. III y 185 fr. II LA)
    let nivelDatosInexactos = normalizarNivel(rlRaw?.datos_inexactos?.nivel);
    const hallazgosDatosInexactos: string[] = Array.isArray(rlRaw?.datos_inexactos?.hallazgos_clave)
      ? [...rlRaw.datos_inexactos.hallazgos_clave]
      : [];

    if (tieneFraccionInvalida) {
      nivelDatosInexactos = elevarNivel(nivelDatosInexactos, 'Rojo');
      hallazgosDatosInexactos.push('Fracción arancelaria no localizada en TIGIE 2026 (Anexo 19).');
    }
    if (alertaDiferenciaVA) {
      nivelDatosInexactos = elevarNivel(nivelDatosInexactos, 'Amarillo');
      hallazgosDatosInexactos.push('Diferencia aritmética detectada en el cálculo del Valor en Aduana.');
    }

    // Solo escalar a Rojo por cruce de factura si existe discrepancia real en valor, incoterm o moneda
    const hayDiscrepanciaRealFactura =
      cruceFacturaNormalizado.realizado &&
      (cruceFacturaNormalizado.coincide_valor === false ||
        cruceFacturaNormalizado.coincide_incoterm === false ||
        cruceFacturaNormalizado.coincide_moneda === false);

    if (hayDiscrepanciaRealFactura) {
      nivelDatosInexactos = elevarNivel(nivelDatosInexactos, 'Rojo');
      if (hallazgosDatosInexactos.length === 0) {
        hallazgosDatosInexactos.push('Discrepancia en valor, incoterm o moneda al cruzar Pedimento vs. Factura(s).');
      }
    }

    let multaDatosInexactos =
      nivelDatosInexactos === 'Verde'
        ? 0
        : Math.max(0, Math.round(aNumero(rlRaw?.datos_inexactos?.multa_estimada_mxn)));
    if (nivelDatosInexactos !== 'Verde' && multaDatosInexactos === 0) {
      multaDatosInexactos = 2330; // Piso referencial Art. 185 fr. II LA por pedimento
    }

    // 2) Omisión de Contribuciones y Cuotas Compensatorias (Art. 176 fr. I y 178 fr. I LA)
    let nivelOmision = normalizarNivel(rlRaw?.omision_contribuciones_cc?.nivel);
    const hallazgosOmision: string[] = Array.isArray(rlRaw?.omision_contribuciones_cc?.hallazgos_clave)
      ? [...rlRaw.omision_contribuciones_cc.hallazgos_clave]
      : [];
    let aplicaCC = Boolean(rlRaw?.omision_contribuciones_cc?.aplica_cuota_compensatoria_posible);

    if (alertaIncrementablesCero) {
      nivelOmision = elevarNivel(nivelOmision, 'Amarillo');
      hallazgosOmision.push(`Incoterm ${incoterm} con incrementables en $0: posible subvaluación de base gravable (IGI/IVA).`);
    }
    if (partidasSensiblesCC.length > 0) {
      aplicaCC = true;
      nivelOmision = elevarNivel(nivelOmision, 'Amarillo');
      hallazgosOmision.push(...partidasSensiblesCC.slice(0, 2));
    }

    const contribOmitida = Math.max(0, Math.round(aNumero(rlRaw?.omision_contribuciones_cc?.contribucion_omitida_estimada_mxn)));
    let multaOmision =
      nivelOmision === 'Verde'
        ? 0
        : Math.max(0, Math.round(aNumero(rlRaw?.omision_contribuciones_cc?.multa_estimada_mxn)));
    if (nivelOmision !== 'Verde' && multaOmision === 0 && contribOmitida > 0) {
      multaOmision = Math.round(contribOmitida * 1.3); // 130% mínimo Art. 178 fr. I LA
    }

    // 3) Incumplimiento de RRNAs y NOMs (Art. 176 fr. II, 178 fr. IV y 151 fr. II LA - PAMA)
    let nivelRrnas = normalizarNivel(rlRaw?.incumplimiento_rrnas?.nivel);
    const hallazgosRrnas: string[] = Array.isArray(rlRaw?.incumplimiento_rrnas?.hallazgos_clave)
      ? [...rlRaw.incumplimiento_rrnas.hallazgos_clave]
      : [];
    const riesgoPama = Boolean(rlRaw?.incumplimiento_rrnas?.riesgo_pama);

    if (partidasConNomSinIdentificador.length > 0) {
      nivelRrnas = elevarNivel(nivelRrnas, 'Amarillo');
      hallazgosRrnas.push(...partidasConNomSinIdentificador.slice(0, 3));
    }

    let multaRrnas =
      nivelRrnas === 'Verde'
        ? 0
        : Math.max(0, Math.round(aNumero(rlRaw?.incumplimiento_rrnas?.multa_estimada_mxn)));
    if (nivelRrnas === 'Rojo' && multaRrnas === 0 && valorComercialMxn > 0) {
      multaRrnas = Math.round(valorComercialMxn * (riesgoPama ? 0.7 : 0.02));
    }

    const multaTotalEvitada = multaDatosInexactos + multaOmision + multaRrnas;

    const riesgoLegalNormalizado = {
      datos_inexactos: {
        nivel: nivelDatosInexactos,
        hallazgos_clave: Array.from(new Set(hallazgosDatosInexactos)).slice(0, 4),
        fundamento:
          rlRaw?.datos_inexactos?.fundamento ||
          'Art. 184 fr. III, Art. 185 fr. II LA y Anexo 19 RGCE',
        multa_estimada_mxn: multaDatosInexactos,
        nota_calculo:
          rlRaw?.datos_inexactos?.nota_calculo ||
          (nivelDatosInexactos === 'Verde'
            ? 'Sin inconsistencias detectadas en campos críticos del Anexo 19.'
            : 'Multa referencial por datos inexactos en pedimento (~$2,330 a $3,310 MXN por documento).'),
      },
      omision_contribuciones_cc: {
        nivel: nivelOmision,
        aplica_cuota_compensatoria_posible: aplicaCC,
        hallazgos_clave: Array.from(new Set(hallazgosOmision)).slice(0, 4),
        fundamento:
          rlRaw?.omision_contribuciones_cc?.fundamento ||
          'Art. 176 fr. I y Art. 178 fr. I LA (130% a 150% de contribuciones omitidas)',
        contribucion_omitida_estimada_mxn: contribOmitida,
        multa_estimada_mxn: multaOmision,
        nota_calculo:
          rlRaw?.omision_contribuciones_cc?.nota_calculo ||
          (nivelOmision === 'Verde'
            ? 'Sin indicios de omisión de IGI, IVA, DTA o cuotas compensatorias.'
            : aplicaCC
              ? 'Validar cuotas compensatorias aplicables; multa legal del 130% al 150% sobre contribuciones omitidas.'
              : 'Multa legal del 130% al 150% sobre contribuciones omitidas más actualización y recargos.'),
      },
      incumplimiento_rrnas: {
        nivel: nivelRrnas,
        riesgo_pama: riesgoPama,
        hallazgos_clave: Array.from(new Set(hallazgosRrnas)).slice(0, 4),
        fundamento:
          rlRaw?.incumplimiento_rrnas?.fundamento ||
          'Art. 176 fr. II, Art. 178 fr. IV y Art. 151 fr. II LA',
        multa_estimada_mxn: multaRrnas,
        nota_calculo:
          rlRaw?.incumplimiento_rrnas?.nota_calculo ||
          (nivelRrnas === 'Verde'
            ? 'Sin incumplimientos aparentes de NOMs o RRNAs.'
            : riesgoPama
              ? 'Riesgo de Embargo Precautorio (PAMA) y multa del 70% al 100% del valor comercial.'
              : 'Confirmar cumplimiento/exención de NOMs (multa del 2%–10% en NOMs comerciales o 70%–100% en permisos).'),
      },
      multa_total_evitada_mxn: multaTotalEvitada,
    };

    const reporteCompleto: any = {
      ...auditoria,
      partidas: partidasVerificadas,
      cruce_factura: cruceFacturaNormalizado,
      riesgo_legal: riesgoLegalNormalizado,
      hallazgos: hallazgosCombinados,
      carpeta: carpetaLimpia,
      archivos_analizados: {
        pedimento: archivoPedimento.name,
        factura: nombresFacturas || null,
        facturas: archivosFactura.map((f) => f.name),
      },
    };

    // Guardar en historial_auditorias
    const califNum = Math.max(0, Math.min(100, Math.round(aNumero(auditoria?.calificacion_cumplimiento))));
    const { data: insertado } = await supabase
      .from('historial_auditorias')
      .insert({
        user_id: user.id,
        carpeta: carpetaLimpia,
        numero_pedimento: enc.numero_pedimento || 'Sin número',
        clave_pedimento: enc.clave_pedimento || null,
        rfc_importador: enc.rfc_importador || null,
        razon_social: enc.razon_social || null,
        estatus_general: auditoria?.estatus_general || 'Con Observaciones',
        calificacion_cumplimiento: califNum,
        archivo_pedimento: archivoPedimento.name,
        archivo_factura: nombresFacturas || null,
        reporte_completo: reporteCompleto,
      })
      .select('id')
      .single();

    if (insertado?.id) {
      reporteCompleto.id = insertado.id;
    }

    // Descontar 1 consulta al usuario
    const nuevasUsadas = (perfil.consultas_usadas || 0) + 1;
    await supabase
      .from('perfiles_usuario')
      .update({ consultas_usadas: nuevasUsadas })
      .eq('id', user.id);

    return NextResponse.json({
      ...reporteCompleto,
      perfil_actualizado: {
        ...perfil,
        consultas_usadas: nuevasUsadas,
      },
    });
  } catch (error: any) {
    console.error('Error en Auditor de Pedimentos:', error);
    const mensajeError =
      error?.status === 503 || error?.message?.includes('high demand')
        ? 'Alta demanda temporal en Google AI. Intenta nuevamente en unos segundos.'
        : `Detalle técnico: ${error?.message || JSON.stringify(error)}`;

    return NextResponse.json({ error: mensajeError }, { status: 500 });
  }
}