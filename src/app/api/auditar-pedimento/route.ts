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
      partes.push(`--- Hoja: ${sheetName} ---\n${csv.slice(0, 35000)}`);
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
    const archivoFactura = formData.get('factura') as File | null;
    const carpetaRaw = (formData.get('carpeta') as string) || '';
    const carpetaLimpia = carpetaRaw.trim().slice(0, 60) || null;

    if (!archivoPedimento || archivoPedimento.size === 0) {
      return NextResponse.json(
        { error: 'Por favor adjunta el archivo del pedimento (PDF o imagen).' },
        { status: 400 }
      );
    }

    const pesoTotal = archivoPedimento.size + (archivoFactura?.size || 0);
    if (pesoTotal > 4.2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Los archivos exceden 4 MB en conjunto. Comprime el PDF o sube las páginas principales.' },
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

    let tieneFactura = false;
    if (archivoFactura && archivoFactura.size > 0) {
      tieneFactura = true;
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

    const promptUsuario = tieneFactura
      ? 'Analiza el PEDIMENTO adjunto (primer archivo) y haz un cruce exhaustivo contra la FACTURA COMERCIAL / COVE adjunta (segundo documento, en PDF/imagen o tabla Excel/CSV). Compara: 1) Número de factura/COVE y proveedor/importador, 2) Incoterm y moneda, 3) Valor comercial/total y conversión a Valor en Aduana e incrementables, 4) Partida por partida / SKU / cantidades / unidades de medida y descripciones. Registra cada discrepancia en "cruce_factura.diferencias_detectadas" y como hallazgo en "hallazgos". Genera también el checklist de expediente.'
      : 'Analiza el PEDIMENTO adjunto. Extrae sus datos principales, partidas y contribuciones, detecta posibles errores, omisiones o riesgos de multa por datos inexactos (Art. 184/185 LA), y genera el checklist de expediente electrónico (Art. 59 LA).';

    contenidos.push(promptUsuario);

    const systemInstruction = `
Eres un Auditor Senior de Comercio Exterior y Glosa Preventiva de Pedimentos en México (Ley Aduanera, Anexo 22 RGCE, Art. 59, 65, 184 y 185 LA).

Tu misión es extraer fielmente los datos del pedimento adjunto (y compararlo contra la factura comercial si fue adjuntada) para entregar una auditoría preventiva clara, ejecutiva y sin inventar cifras.

REGLAS ESTRICTAS:
1. Si un campo no es legible o no aparece en el documento, coloca null o "No visible" — NUNCA inventes números ni RFCs.
2. Extrae hasta las 15 partidas principales del pedimento. En cada fracción devuelve 8 dígitos (XXXX.XX.XX) y el NICO de 2 dígitos.
3. En "hallazgos" clasifica cada observación por severidad:
  - "Critico": Errores graves que detonan multa o PAMA (ej. discrepancia de valor/incoterm/cantidad/SKU contra factura, fracción inválida, omisión de permiso/NOM evidente, falta de e-documents obligatorios).
  - "Advertencia": Riesgos de dato inexacto (Art. 184-III LA) o campos por validar (ej. incrementables en cero con incoterm EXW/FOB, falta de acuse de valor/MVE, identificadores por confirmar, diferencias menores de redondeo o unidad de medida entre factura y pedimento).
  - "OK": Puntos importantes que sí están bien capturados y consistentes.
3.1. EXENCIÓN DE DTA POR TRATADOS (Regla 5.1.4 RGCE / Art. 49 LFD): Si las partidas declaran identificador "TL" con país de origen de un tratado que exenta DTA (ej. T-MEC: USA/CAN, TLCUEM, Chile, Colombia, Costa Rica, El Salvador, Guatemala, Honduras, Nicaragua, Israel o Panamá), el DTA en $0.00 NO es un error crítico ni omisión de contribuciones. En ese caso, clasifícalo como "OK" (o "Advertencia" menor solo si falta confirmar la certificación de origen en expediente).
4. CRUCE PEDIMENTO VS. FACTURA COMERCIAL (cuando se adjunta factura):
  - Pon "cruce_factura.realizado": true.
  - Verifica: (a) monto total / valor comercial en moneda de factura y su equivalencia en pedimento, (b) Incoterm declarado vs. facturado, (c) moneda (USD, MXN, EUR, etc.), (d) número de factura/COVE y proveedor/importador, y (e) partidas, SKUs/estilos, cantidades y unidades de medida.
  - Si hay diferencias (por ejemplo, partidas faltantes o sobrantes en pedimento, cantidades distintas, precios unitarios o totales distintos, distinto Incoterm, distinta moneda o falta de incrementables por el Incoterm), márcalo en false en el campo correspondiente, agrégalas en "cruce_factura.diferencias_detectadas" y genera también un hallazgo en "hallazgos".
5. En "checklist_expediente" evalúa los documentos clave del Art. 59 de la Ley Aduanera (Pedimento validado/pagado, Factura Comercial / COVE, Documento de Transporte BL/AWB/Carta Porte, Manifestación de Valor Electrónica MVE, Certificado de Origen si aplica tratado, Cumplimiento de NOMs/RRNAs, Comprobante de pago/transferencia). Indica si aparece referenciado en el pedimento ("Presente" si se adjuntó o aparece su e-document/COVE claramente, "Por Verificar" si solo se menciona o requiere acuse adicional, "Faltante" si no hay rastro).
6. Responde ÚNICAMENTE con JSON válido con esta estructura exacta (sin markdown):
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
  "hallazgos": [
    {
      "severidad": "Critico | Advertencia | OK",
      "categoria": "Valoración | Fracción | Contribuciones | Documentación | Anexo 22",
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

    const partidasVerificadas = partidasRaw.map((p: any, idx: number) => {
      const f8 = String(p?.fraccion || '').replace(/\D/g, '').slice(0, 8);
      const n2 = String(p?.nico || '00').replace(/\D/g, '').slice(-2).padStart(2, '0');
      const n10 = `${f8}${n2}`;

      const candidatos = mapaTigie.get(f8) || [];
      const exacto = candidatos.find((c) => c.nico === n10) || candidatos[0];

      if (!exacto && f8.length === 8) {
        hallazgosSistema.push({
          severidad: 'Critico',
          categoria: 'Fracción',
          titulo: `Partida ${p?.secuencia || idx + 1}: Fracción ${formatearFraccion(f8)} no encontrada en TIGIE 2026`,
          detalle: 'La fracción capturada en el pedimento no coincide con el catálogo TIGIE 2026 vigente en Supabase. Verifica si es una fracción derogada o error de captura.',
          fundamento: 'LIGIE 2026 / Art. 184 fr. III LA',
        });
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
              noms_oficiales: (exacto.regulaciones_nom || []).map((n) => n.norma_referencia).filter(Boolean),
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
    const sumaIncrementables =
      aNumero(enc.fletes) +
      aNumero(enc.seguros) +
      aNumero(enc.embalajes) +
      aNumero(enc.otros_incrementables);
    const incoterm = String(enc.incoterm || '').toUpperCase().trim();

    if (['EXW', 'FCA', 'FOB'].includes(incoterm) && sumaIncrementables === 0 && valorAduana > 0) {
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

    const reporteCompleto: any = {
      ...auditoria,
      partidas: partidasVerificadas,
      cruce_factura: cruceFacturaNormalizado,
      hallazgos: hallazgosCombinados,
      carpeta: carpetaLimpia,
      archivos_analizados: {
        pedimento: archivoPedimento.name,
        factura: archivoFactura?.name || null,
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
        archivo_factura: archivoFactura?.name || null,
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