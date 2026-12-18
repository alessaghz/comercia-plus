import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';
import * as XLSX from 'xlsx';
import { INDICE_COMPACTO_CAPITULOS, MAPA_CAPITULOS } from '@/lib/ligie-capitulos';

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

interface FilaTigie {
  seccion: string;
  capitulo: string;
  partida: string;
  subpartida: string;
  fraccion: string;
  nico: string;
  descripcion: string;
  descripcion_fraccion?: string | null;
  arancel_importacion: number | null;
  arancel_texto?: string | null;
  arancel_exportacion?: string | null;
  unidad_medida: string;
  regulaciones_nom?: Array<{
    tipo_regulacion?: string;
    norma_referencia?: string;
    descripcion_cumplimiento?: string;
    excepciones?: string;
  }>;
}

interface PerfilUsuario {
  id: string;
  email: string | null;
  plan: string;
  limite_consultas: number;
  consultas_usadas: number;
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

  if (existente) {
    return existente as PerfilUsuario;
  }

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

function parsearJsonSeguro(textoRaw: string): any {
  let limpio = textoRaw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const inicio = limpio.indexOf('{');
  const fin = limpio.lastIndexOf('}');
  if (inicio !== -1 && fin !== -1 && fin > inicio) {
    limpio = limpio.slice(inicio, fin + 1);
  }

  try {
    return JSON.parse(limpio);
  } catch {
    const sinComasSobrantes = limpio.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(sinComasSobrantes);
  }
}

async function llamarGeminiJSON(
  contents: any[],
  systemInstruction: string,
  temperature = 0.1
): Promise<any> {
  let ultimoError: any = null;

  for (const modelo of MODELOS) {
    for (let intento = 1; intento <= 2; intento++) {
      try {
        const response = await ai.models.generateContent({
          model: modelo,
          contents,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            temperature,
          },
        });
        if (response?.text) {
          return parsearJsonSeguro(response.text);
        }
      } catch (err: any) {
        ultimoError = err;
        const esErrorJson = err instanceof SyntaxError || err?.message?.includes('JSON');
        if (
          esErrorJson ||
          err?.status === 503 ||
          err?.message?.includes('high demand') ||
          err?.status === 404
        ) {
          await esperar(1500);
        } else {
          break;
        }
      }
    }
  }

  throw ultimoError || new Error('Los modelos no respondieron con JSON válido tras los reintentos.');
}

async function consultarPartidasPorCapitulos(capitulos: string[]) {
  const PAGE_SIZE = 1000;
  let from = 0;
  const filas: Array<{
    capitulo: string;
    partida: string;
    descripcion_fraccion: string | null;
    descripcion: string;
  }> = [];

  while (true) {
    const { data, error } = await supabase
      .from('tigie_catalogo')
      .select('capitulo, partida, descripcion_fraccion, descripcion')
      .in('capitulo', capitulos)
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    filas.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return filas;
}

async function consultarCatalogoPorPartidas(partidas: string[]): Promise<FilaTigie[]> {
  const PAGE_SIZE = 1000;
  let from = 0;
  const filas: FilaTigie[] = [];

  while (true) {
    const { data, error } = await supabase
      .from('tigie_catalogo')
      .select(`
        seccion,
        capitulo,
        partida,
        subpartida,
        fraccion,
        nico,
        descripcion,
        descripcion_fraccion,
        arancel_importacion,
        arancel_texto,
        arancel_exportacion,
        unidad_medida,
        regulaciones_nom (
          tipo_regulacion,
          norma_referencia,
          descripcion_cumplimiento,
          excepciones
        )
      `)
      .in('partida', partidas)
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    filas.push(...(data as FilaTigie[]));
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return filas;
}

function formatearFraccion(f8: string) {
  const d = f8.replace(/\D/g, '').padStart(8, '0').slice(0, 8);
  return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`;
}

function formatearSubpartida(s6: string) {
  const d = s6.replace(/\D/g, '').padStart(6, '0').slice(0, 6);
  return `${d.slice(0, 4)}.${d.slice(4, 6)}`;
}

function formatearPartida(p4: string) {
  const d = p4.replace(/\D/g, '').padStart(4, '0').slice(0, 4);
  return `${d.slice(0, 2)}.${d.slice(2, 4)}`;
}

function formatearIgiOficial(fila: FilaTigie): string {
  if (fila.arancel_texto && fila.arancel_texto.trim() !== '') {
    return fila.arancel_texto.trim();
  }
  const num = Number(fila.arancel_importacion ?? 0);
  if (Number.isNaN(num) || num === 0) return 'Exento (0%)';
  return `${num}%`;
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

function extraerTextoExcel(buffer: Buffer, nombreArchivo: string, etiqueta: string): string {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const partes: string[] = [`ARCHIVO EXCEL/CSV DE ${etiqueta} (${nombreArchivo}):`];

  for (const sheetName of workbook.SheetNames.slice(0, 5)) {
    const hoja = workbook.Sheets[sheetName];
    if (!hoja) continue;
    const csv = XLSX.utils.sheet_to_csv(hoja, { blankrows: false });
    if (csv.trim()) {
      partes.push(`--- Hoja: ${sheetName} ---\n${csv.slice(0, 30000)}`);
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

    const perfil = await obtenerOCrearPerfil(user.id, user.email);

    const { data, error } = await supabase
      .from('historial_clasificaciones')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    return NextResponse.json({
      historial: data || [],
      perfil,
    });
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
      return NextResponse.json({ error: 'Falta el ID del dictamen.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('historial_clasificaciones')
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
      return NextResponse.json({ error: 'Falta el ID del dictamen a eliminar.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('historial_clasificaciones')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;

    return NextResponse.json({ ok: true, id });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo eliminar el dictamen.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Debes iniciar sesión para realizar clasificaciones.' },
        { status: 401 }
      );
    }

    const perfil = await obtenerOCrearPerfil(user.id, user.email);
    const esAdmin = perfil.plan === 'admin';

    if (!esAdmin && perfil.consultas_usadas >= perfil.limite_consultas) {
      return NextResponse.json(
        {
          error: `Has alcanzado tu límite de ${perfil.limite_consultas} consultas disponibles en tu plan actual. Contacta al administrador para ampliar tu cuota.`,
        },
        { status: 403 }
      );
    }

    const formData = await request.formData();
    const descripcionProducto = (formData.get('descripcionProducto') as string) || '';
    const carpetaRaw = (formData.get('carpeta') as string) || '';
    const carpetaLimpia = carpetaRaw.trim().slice(0, 60) || null;
    const archivo = formData.get('archivo') as File | null;
    const certificadoOrigen = formData.get('certificadoOrigen') as File | null;

    if (!descripcionProducto.trim() && !archivo && !certificadoOrigen) {
      return NextResponse.json(
        { error: 'Proporciona una descripción técnica o adjunta una foto, ficha técnica PDF o Excel.' },
        { status: 400 }
      );
    }

    const pesoTotal = (archivo?.size || 0) + (certificadoOrigen?.size || 0);
    if (pesoTotal > 4.2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Los archivos adjuntos superan 4.2 MB en conjunto. Comprime el archivo antes de subirlo.' },
        { status: 413 }
      );
    }

    let adjuntoInline: any = null;
    let textoAdjuntoExcel: string | null = null;
    if (archivo && archivo.size > 0) {
      const arrayBuffer = await archivo.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (esArchivoExcelOCsv(archivo)) {
        textoAdjuntoExcel = extraerTextoExcel(buffer, archivo.name, 'FICHA / MERCANCÍA');
      } else {
        adjuntoInline = {
          inlineData: {
            data: buffer.toString('base64'),
            mimeType: archivo.type || 'application/pdf',
          },
        };
      }
    }

    let cooInline: any = null;
    let textoCooExcel: string | null = null;
    if (certificadoOrigen && certificadoOrigen.size > 0) {
      const arrayBuffer = await certificadoOrigen.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (esArchivoExcelOCsv(certificadoOrigen)) {
        textoCooExcel = extraerTextoExcel(buffer, certificadoOrigen.name, 'CERTIFICADO DE ORIGEN');
      } else {
        cooInline = {
          inlineData: {
            data: buffer.toString('base64'),
            mimeType: certificadoOrigen.type || 'application/pdf',
          },
        };
      }
    }

    const tieneAdjunto = Boolean(adjuntoInline || textoAdjuntoExcel);
    const tieneCoo = Boolean(cooInline || textoCooExcel);

    const textoBaseUsuario = descripcionProducto.trim()
      ? `Mercancía a clasificar en México:\n"${descripcionProducto.trim()}"`
      : tieneAdjunto
        ? 'Analiza el archivo adjunto e identifica la mercancía para clasificarla en México.'
        : 'Analiza la mercancía principal del Certificado de Origen adjunto para clasificarla en México.';

    // ETAPA 1: Perfil merceológico multilingüe + 1 a 3 Capítulos candidatos
    const promptEtapa1 = `
Clasificador aduanal experto en LIGIE (7ma Enmienda) y Reglas Generales 1 a 6.
Identifica el perfil merceológico y selecciona de 1 a 3 CAPÍTULOS candidatos del índice oficial.
Traduce mentalmente cualquier idioma (EN, ZH, JA, KO, DE, IT, etc.) y responde TODO en español técnico aduanero mexicano, indicando "idioma_detectado".
Considera notas legales de exclusión y anota en "datos_faltantes" atributos decisivos no especificados.

ÍNDICE LIGIE:
${INDICE_COMPACTO_CAPITULOS}

Responde ÚNICAMENTE con JSON válido:
{
  "idioma_detectado": "Español",
  "perfil_merceologico": {
    "materia": "",
    "funcion": "",
    "proceso_presentacion": "",
    "datos_faltantes": []
  },
  "capitulos_candidatos": ["XX"]
}
`;

    const contenidosEtapa1: any[] = [];
    if (adjuntoInline) {
      contenidosEtapa1.push(adjuntoInline);
    } else if (textoAdjuntoExcel) {
      contenidosEtapa1.push(textoAdjuntoExcel);
    } else if (!descripcionProducto.trim() && cooInline) {
      contenidosEtapa1.push(cooInline);
    } else if (!descripcionProducto.trim() && textoCooExcel) {
      contenidosEtapa1.push(textoCooExcel);
    }
    contenidosEtapa1.push(textoBaseUsuario);

    const resEtapa1 = await llamarGeminiJSON(contenidosEtapa1, promptEtapa1, 0.1);

    const capitulosCandidatos: string[] = Array.from(
      new Set<string>(
        (Array.isArray(resEtapa1?.capitulos_candidatos)
          ? (resEtapa1.capitulos_candidatos as unknown[])
          : []
        )
          .map((c) => String(c).replace(/\D/g, '').padStart(2, '0'))
          .filter((c) => MAPA_CAPITULOS.has(c))
      )
    ).slice(0, 3);

    if (capitulosCandidatos.length === 0) {
      return NextResponse.json(
        { error: 'No se pudo identificar un capítulo LIGIE candidato. Agrega más detalle técnico del producto.' },
        { status: 422 }
      );
    }

    // ETAPA 2: Filtro de Partidas (4 dígitos) usando SOLO partidas reales de Supabase
    const filasResumen = await consultarPartidasPorCapitulos(capitulosCandidatos);

    if (filasResumen.length === 0) {
      return NextResponse.json(
        {
          error: `Los capítulos identificados (${capitulosCandidatos.join(', ')}) aún no tienen registros cargados en tigie_catalogo.`,
        },
        { status: 404 }
      );
    }

    const mapaPartidas = new Map<string, Set<string>>();
    for (const f of filasResumen) {
      if (!mapaPartidas.has(f.partida)) mapaPartidas.set(f.partida, new Set());
      const setDesc = mapaPartidas.get(f.partida)!;
      if (setDesc.size < 4) {
        const d = (f.descripcion_fraccion || f.descripcion || '').slice(0, 90);
        if (d) setDesc.add(d);
      }
    }

    const todasPartidas = Array.from(mapaPartidas.keys());
    let partidasElegidas: string[] = todasPartidas;

    if (filasResumen.length > 120 || todasPartidas.length > 6) {
      const listaPartidasTexto = todasPartidas
        .sort()
        .map((p) => `${p}: ${Array.from(mapaPartidas.get(p) || []).join(' | ')}`)
        .join('\n');

      const promptEtapa2 = `
Clasificador aduanal LIGIE. Selecciona de 1 a 4 PARTIDAS (4 dígitos) ÚNICAMENTE de la lista real de BD, priorizando especificidad (Regla 3a).

PERFIL: ${JSON.stringify(resEtapa1.perfil_merceologico || {})}

PARTIDAS BD:
${listaPartidasTexto}

Responde ÚNICAMENTE con JSON válido:
{ "partidas_candidatas": ["XXXX"] }
`;

      const resEtapa2 = await llamarGeminiJSON([textoBaseUsuario], promptEtapa2, 0.1);
      const filtradas: string[] = Array.from(
        new Set<string>(
          (Array.isArray(resEtapa2?.partidas_candidatas)
            ? (resEtapa2.partidas_candidatas as unknown[])
            : []
          )
            .map((p) => String(p).replace(/\D/g, '').padStart(4, '0').slice(0, 4))
            .filter((p) => mapaPartidas.has(p))
        )
      ).slice(0, 4);

      partidasElegidas = filtradas.length > 0 ? filtradas : todasPartidas.slice(0, 4);
    }

    // ETAPA 3: Dictamen final usando SOLO fracciones, NICOs y NOMs reales (+ C.O.O. si aplica)
    const catalogoCandidato = await consultarCatalogoPorPartidas(partidasElegidas);

    const catalogoParaPrompt = catalogoCandidato.slice(0, 350).map((f) => ({
      fraccion: formatearFraccion(f.fraccion),
      nico: f.nico.slice(-2),
      nico_10: f.nico,
      descripcion: f.descripcion,
      igi: formatearIgiOficial(f),
      umt: f.unidad_medida,
      noms: (f.regulaciones_nom || []).map((n) => ({
        norma: n.norma_referencia,
        tipo: n.tipo_regulacion,
        detalle: n.descripcion_cumplimiento,
        excepciones: n.excepciones,
      })),
    }));

    const datosFaltantes: string[] = Array.isArray(resEtapa1?.perfil_merceologico?.datos_faltantes)
      ? resEtapa1.perfil_merceologico.datos_faltantes
      : [];

    const bloqueInstruccionCoo = tieneCoo
      ? `
6. C.O.O. ADJUNTO: Evalúa tratado aplicable en México (T-MEC, TLCUEM, CPTPP, etc. o no preferencial), vigencia, criterio de origen, si "producto_cubierto" es true/false, "modo_simulador" ("tmec" | "otro_tlc" | "general") y "exenta_dta". Incluye "analisis_coo".`
      : '';

    const bloqueSchemaCoo = tieneCoo
      ? `,
  "analisis_coo": {
    "presente": true,
    "tratado_detectado": "",
    "modo_simulador": "tmec | otro_tlc | general",
    "pais_origen": "",
    "criterio_origen": "",
    "vigencia": "",
    "estatus_validez": "Válido | Revisar | Inválido",
    "producto_cubierto": true,
    "igi_preferencial_sugerido": 0,
    "exenta_dta": true,
    "observaciones": ""
  }`
      : '';

    const systemInstructionFinal = `
Perito clasificador aduanal LIGIE México. Elige OBLIGATORIAMENTE fracción (8 dígitos) y NICO (2 dígitos) existentes en BASE DE DATOS OFICIAL VERIFICADA. Nunca inventes fracciones, NICOs ni IGI.

PERFIL: ${JSON.stringify(resEtapa1?.perfil_merceologico || {})}

BD TIGIE:
${JSON.stringify(catalogoParaPrompt)}

REGLAS:
1. Idioma en español técnico aduanero; conserva SKUs/modelos; reporta "idioma_detectado".
2. Cita Reglas Generales (1-6) y Notas aplicables. Si faltan datos clave, pon "nivel_confianza": "Medio" o "Bajo" y detállalos en "alertas_riesgo".
3. IVA ("16%" o "0%" según Art. 2-A LIVA). No pidas permisos fitosanitarios/SENASICA si el producto procesado/envasado está exento. En "documentos_carpeta" NUNCA menciones tratados inexistentes en México (ej. NO existe TLC México-Corea ni México-China); cita únicamente tratados vigentes reales (T-MEC, TLCUEM, CPTPP, Alianza del Pacífico, AAE México-Japón, etc.) y NO sugieras Certificado de Origen si el IGI general ya es "Exento (0%)", salvo que aplique exención de DTA bajo un tratado vigente real.
4. Incluye "riesgo_legal" preventivo (Verde | Amarillo | Rojo) evaluando:
   - "datos_inexactos" (Anexo 19 / Art. 184-III LA): si faltan datos técnicos (composición, marca/modelo, uso, UMT) que causen error al capturar pedimento.
   - "omision_contribuciones_cc" (Art. 176-I y 178-I LA): riesgo de cuotas compensatorias (ej. China/Asia en textil, calzado, acero, cerámica) o aplicación indebida de TLC/IGI.
   - "incumplimiento_rrnas" (Art. 176-II, 178-IV y 151-II LA): NOMs comerciales (2%–10%) o permisos/COFEPRIS/SEMARNAT/padrones ("riesgo_pama": true, 70%–100%).
5. Sé conciso y ejecutivo (máx. 2 líneas por campo).${bloqueInstruccionCoo}

Responde ÚNICAMENTE con JSON válido:
{
  "idioma_detectado": "${resEtapa1?.idioma_detectado || 'Español'}",
  "titulo_dictamen": "",
  "capitulo": "XX",
  "partida": "XX.XX",
  "subpartida": "XXXX.XX",
  "fraccion": "XXXX.XX.XX",
  "nico": "XX",
  "descripcion_oficial": "",
  "arancel_igi": "",
  "iva_aplicable": "16%",
  "unidad_medida": "",
  "nivel_confianza": "Alto | Medio | Bajo",
  "identificacion": {
    "nombre_comercial": "",
    "nombre_tecnico": "",
    "estructura": "",
    "sistemas_funcion": ""
  },
  "sustento": {
    "regla_nota_principal": "",
    "criterio_diferencial": ""
  },
  "desglose_ligie": {
    "capitulo_desc": "",
    "partida_desc": "",
    "subpartida_desc": "",
    "fraccion_nico_desc": ""
  },
  "analisis_merceologico": "",
  "fundamento_ligie": "",
  "noms_aplicables": [
    {
      "norma": "",
      "tipo": "",
      "detalle": "",
      "excepciones": ""
    }
  ],
  "documentos_carpeta": ["", "", ""],
  "alertas_riesgo": "",
  "riesgo_legal": {
    "datos_inexactos": {
      "nivel": "Verde | Amarillo | Rojo",
      "puntos_preventivos": []
    },
    "omision_contribuciones_cc": {
      "nivel": "Verde | Amarillo | Rojo",
      "aplica_cuota_compensatoria_posible": false,
      "puntos_preventivos": []
    },
    "incumplimiento_rrnas": {
      "nivel": "Verde | Amarillo | Rojo",
      "riesgo_pama": false,
      "puntos_preventivos": []
    }
  }${bloqueSchemaCoo}
}
`;

    const contenidosFinal: any[] = [];
    if (adjuntoInline) {
      contenidosFinal.push('ARCHIVO DE MERCANCÍA:');
      contenidosFinal.push(adjuntoInline);
    } else if (textoAdjuntoExcel) {
      contenidosFinal.push(textoAdjuntoExcel);
    }
    if (cooInline) {
      contenidosFinal.push('CERTIFICADO DE ORIGEN:');
      contenidosFinal.push(cooInline);
    } else if (textoCooExcel) {
      contenidosFinal.push(textoCooExcel);
    }
    contenidosFinal.push(textoBaseUsuario);

    const resultado = await llamarGeminiJSON(contenidosFinal, systemInstructionFinal, 0.1);

    // ETAPA 4: Candado Anti-Error Determinístico (Supabase manda en códigos y tasas)
    const fraccion8IA = String(resultado?.fraccion || '').replace(/\D/g, '').slice(0, 8);
    const nico2IA = String(resultado?.nico || '00').replace(/\D/g, '').slice(-2).padStart(2, '0');
    const nico10IA = `${fraccion8IA}${nico2IA}`;

    let registroOficial: FilaTigie | undefined =
      catalogoCandidato.find((f) => f.nico === nico10IA) ||
      catalogoCandidato.find((f) => f.fraccion === fraccion8IA);

    if (!registroOficial && fraccion8IA.length === 8) {
      const { data: directo } = await supabase
        .from('tigie_catalogo')
        .select(`
          seccion, capitulo, partida, subpartida, fraccion, nico,
          descripcion, descripcion_fraccion, arancel_importacion,
          arancel_texto, arancel_exportacion, unidad_medida,
          regulaciones_nom (tipo_regulacion, norma_referencia, descripcion_cumplimiento, excepciones)
        `)
        .eq('fraccion', fraccion8IA)
        .limit(10);

      if (directo && directo.length > 0) {
        const lista = directo as FilaTigie[];
        registroOficial = lista.find((f) => f.nico === nico10IA) || lista[0];
      }
    }

    let alertasFinales = String(resultado?.alertas_riesgo || '').trim();
    if (datosFaltantes.length > 0 && !alertasFinales.toLowerCase().includes('confirmar')) {
      alertasFinales = `${alertasFinales ? `${alertasFinales} ` : ''}Datos recomendados por confirmar: ${datosFaltantes.join(', ')}.`;
    }

    if (registroOficial) {
      resultado.capitulo = registroOficial.capitulo;
      resultado.partida = formatearPartida(registroOficial.partida);
      resultado.subpartida = formatearSubpartida(registroOficial.subpartida);
      resultado.fraccion = formatearFraccion(registroOficial.fraccion);
      resultado.nico = registroOficial.nico.slice(-2);
      resultado.arancel_igi = formatearIgiOficial(registroOficial);
      resultado.unidad_medida = registroOficial.unidad_medida;
      resultado.descripcion_oficial = registroOficial.descripcion;

      if (registroOficial.regulaciones_nom && registroOficial.regulaciones_nom.length > 0) {
        resultado.noms_aplicables = registroOficial.regulaciones_nom.map((n) => ({
          norma: n.norma_referencia || 'NOM Aplicable',
          tipo: n.tipo_regulacion || 'Regulación',
          detalle: n.descripcion_cumplimiento || '',
          excepciones: n.excepciones || '',
        }));
      }
    } else {
      resultado.nivel_confianza = 'Bajo';
      alertasFinales = `VALIDACIÓN REQUERIDA: La fracción sugerida no coincidió exactamente con un registro del catálogo TIGIE cargado. ${alertasFinales}`;
    }

    resultado.alertas_riesgo = alertasFinales;

    const idiomaDetectado = String(
      resultado?.idioma_detectado || resEtapa1?.idioma_detectado || 'Español'
    ).trim();

    let analisisCooNormalizado: any = null;
    if (tieneCoo && resultado?.analisis_coo && typeof resultado.analisis_coo === 'object') {
      const rawCoo = resultado.analisis_coo;
      const modoRaw = String(rawCoo.modo_simulador || 'general').toLowerCase();
      const modoSimulador =
        modoRaw === 'tmec' || modoRaw === 'otro_tlc' ? modoRaw : 'general';
      const igiPrefNum = Number(rawCoo.igi_preferencial_sugerido);

      analisisCooNormalizado = {
        presente: true,
        archivo: certificadoOrigen?.name || null,
        tratado_detectado: String(rawCoo.tratado_detectado || 'No identificado').trim(),
        modo_simulador: modoSimulador,
        pais_origen: String(rawCoo.pais_origen || '').trim(),
        criterio_origen: String(rawCoo.criterio_origen || '').trim(),
        vigencia: String(rawCoo.vigencia || '').trim(),
        estatus_validez: String(rawCoo.estatus_validez || 'Revisar').trim(),
        producto_cubierto: Boolean(rawCoo.producto_cubierto),
        igi_preferencial_sugerido: Number.isNaN(igiPrefNum)
          ? 0
          : Math.max(0, Math.min(100, igiPrefNum)),
        exenta_dta: Boolean(rawCoo.exenta_dta),
        observaciones: String(rawCoo.observaciones || '').trim(),
      };
    }

    // =========================================================================
    // REFUERZO DETERMINÍSTICO DEL SEMÁFORO DE RIESGO LEGAL (0 TOKENS)
    // =========================================================================
    const rlRaw = resultado?.riesgo_legal || {};
    const capituloFinal = String(resultado?.capitulo || '').replace(/\D/g, '').padStart(2, '0');
    const confianzaLower = String(resultado?.nivel_confianza || '').toLowerCase();
    const nomsLista: any[] = Array.isArray(resultado?.noms_aplicables) ? resultado.noms_aplicables : [];

    // 1. Datos Inexactos (Anexo 19 RGCE / Art. 184-III y 185-II LA)
    let nivelDatos = normalizarNivel(rlRaw?.datos_inexactos?.nivel);
    const puntosDatos: string[] = Array.isArray(rlRaw?.datos_inexactos?.puntos_preventivos)
      ? [...rlRaw.datos_inexactos.puntos_preventivos]
      : [];

    if (!registroOficial) {
      nivelDatos = elevarNivel(nivelDatos, 'Rojo');
      puntosDatos.unshift('Fracción no localizada en catálogo TIGIE 2026: validar antes de transmitir pedimento.');
    } else if (confianzaLower.includes('bajo')) {
      nivelDatos = elevarNivel(nivelDatos, 'Rojo');
    } else if (datosFaltantes.length > 0 || confianzaLower.includes('medio')) {
      nivelDatos = elevarNivel(nivelDatos, 'Amarillo');
      if (datosFaltantes.length > 0) {
        const faltantesCortos = datosFaltantes
          .slice(0, 3)
          .map((d) => String(d).replace(/\s*\([^)]*\)/g, '').trim().slice(0, 45))
          .filter(Boolean)
          .join(', ');
        if (faltantesCortos) {
          puntosDatos.push(`Confirmar datos técnicos: ${faltantesCortos}.`);
        }
      }
    }

    // 2. Omisión de Impuestos y Cuotas Compensatorias (Art. 176-I y 178-I LA)
    let nivelOmision = normalizarNivel(rlRaw?.omision_contribuciones_cc?.nivel);
    const puntosOmision: string[] = Array.isArray(rlRaw?.omision_contribuciones_cc?.puntos_preventivos)
      ? [...rlRaw.omision_contribuciones_cc.puntos_preventivos]
      : [];
    let aplicaCC = Boolean(rlRaw?.omision_contribuciones_cc?.aplica_cuota_compensatoria_posible);

    const esTmecValido =
      analisisCooNormalizado?.modo_simulador === 'tmec' &&
      analisisCooNormalizado?.producto_cubierto &&
      String(analisisCooNormalizado?.estatus_validez || '').toLowerCase().includes('válid');

    if (CAPITULOS_CUOTA_COMPENSATORIA.has(capituloFinal) && !esTmecValido) {
      aplicaCC = true;
      nivelOmision = elevarNivel(nivelOmision, 'Amarillo');
      if (puntosOmision.length === 0) {
        puntosOmision.push(
          `Capítulo ${capituloFinal} con alta incidencia de Cuotas Compensatorias: verificar origen (especialmente China/Asia) antes de despachar.`
        );
      }
    }

    if (
      analisisCooNormalizado &&
      (!analisisCooNormalizado.producto_cubierto ||
        String(analisisCooNormalizado.estatus_validez || '').toLowerCase().includes('inválid'))
    ) {
      nivelOmision = elevarNivel(nivelOmision, 'Rojo');
      puntosOmision.unshift(
        'El Certificado de Origen adjunto presenta observaciones o no cubre esta mercancía: no aplicar preferencia arancelaria sin corrección.'
      );
    }

    // 3. Incumplimiento de RRNAs y NOMs (Art. 176-II, 178-IV y 151-II LA - PAMA)
    let nivelRrnas = normalizarNivel(rlRaw?.incumplimiento_rrnas?.nivel);
    const puntosRrnas: string[] = Array.isArray(rlRaw?.incumplimiento_rrnas?.puntos_preventivos)
      ? [...rlRaw.incumplimiento_rrnas.puntos_preventivos]
      : [];
    let riesgoPama = Boolean(rlRaw?.incumplimiento_rrnas?.riesgo_pama);

    if (nomsLista.length > 0) {
      nivelRrnas = elevarNivel(nivelRrnas, 'Amarillo');
      const regexPama = /cofepris|semarnat|sader|senasica|sedena|permiso\s*previo|aviso\s*autom|padr[oó]n|sanitar|zoosanitar|fitosanitar|cuota|cupo/i;
      const hayRegulacionCritica = nomsLista.some((n) =>
        regexPama.test(`${n?.norma || ''} ${n?.tipo || ''} ${n?.detalle || ''}`)
      );

      if (hayRegulacionCritica) {
        riesgoPama = true;
        nivelRrnas = elevarNivel(nivelRrnas, 'Rojo');
      }

      if (puntosRrnas.length === 0) {
        const nombresNoms = nomsLista
          .map((n) => n?.norma)
          .filter(Boolean)
          .slice(0, 3)
          .join(', ');
        if (nombresNoms) {
          puntosRrnas.push(`Acreditar cumplimiento o exención aplicable para: ${nombresNoms}.`);
        }
      }
    }

    const riesgoLegalNormalizado = {
      datos_inexactos: {
        nivel: nivelDatos,
        puntos_preventivos: Array.from(new Set(puntosDatos)).slice(0, 3),
        fundamento: 'Art. 184 fr. III, Art. 185 fr. II LA y Anexo 19 RGCE',
        multa_referencial:
          nivelDatos === 'Verde'
            ? 'Sin riesgo aparente ($0)'
            : '~$2,330 a $3,310 MXN por pedimento',
      },
      omision_contribuciones_cc: {
        nivel: nivelOmision,
        aplica_cuota_compensatoria_posible: aplicaCC,
        puntos_preventivos: Array.from(new Set(puntosOmision)).slice(0, 3),
        fundamento: 'Art. 176 fr. I y Art. 178 fr. I LA',
        multa_referencial:
          nivelOmision === 'Verde'
            ? 'Sin indicios de omisión'
            : '130% a 150% de contribuciones omitidas',
      },
      incumplimiento_rrnas: {
        nivel: nivelRrnas,
        riesgo_pama: riesgoPama,
        puntos_preventivos: Array.from(new Set(puntosRrnas)).slice(0, 3),
        fundamento: 'Art. 176 fr. II, Art. 178 fr. IV y Art. 151 fr. II LA',
        multa_referencial:
          nivelRrnas === 'Verde'
            ? 'Sin RRNAs críticas detectadas'
            : riesgoPama
              ? '70% a 100% valor comercial + PAMA'
              : '2% a 10% (NOM comercial) / 70%–100% (permiso)',
      },
    };

    const payloadCompleto: any = {
      ...resultado,
      idioma_detectado: idiomaDetectado,
      analisis_coo: analisisCooNormalizado,
      riesgo_legal: riesgoLegalNormalizado,
      identificacion: resultado.identificacion,
      sustento: resultado.sustento,
      desglose_ligie: resultado.desglose_ligie,
      documentos_carpeta: resultado.documentos_carpeta,
      titulo_dictamen: resultado.titulo_dictamen,
      capitulo: resultado.capitulo,
      partida: resultado.partida,
      subpartida: resultado.subpartida,
      iva_aplicable: resultado.iva_aplicable,
      carpeta: carpetaLimpia,
      verificado_supabase: Boolean(registroOficial),
    };

    const archivosEtiqueta = [
      archivo ? archivo.name : null,
      certificadoOrigen ? `C.O.O.: ${certificadoOrigen.name}` : null,
    ]
      .filter(Boolean)
      .join(' + ');

    const descripcionGuardada =
      descripcionProducto.trim() ||
      (archivo ? `Análisis de archivo: ${archivo.name}` : `Análisis con C.O.O.: ${certificadoOrigen?.name}`);

    const { data: insertado } = await supabase
      .from('historial_clasificaciones')
      .insert({
        user_id: user.id,
        carpeta: carpetaLimpia,
        descripcion_usuario: descripcionGuardada,
        archivo_adjunto: archivosEtiqueta || null,
        fraccion: resultado.fraccion,
        nico: resultado.nico,
        descripcion_oficial: resultado.descripcion_oficial,
        arancel_igi: resultado.arancel_igi,
        unidad_medida: resultado.unidad_medida,
        analisis_merceologico: resultado.analisis_merceologico,
        fundamento_ligie: resultado.fundamento_ligie,
        noms_aplicables: payloadCompleto,
        nivel_confianza: resultado.nivel_confianza,
        alertas_riesgo: resultado.alertas_riesgo,
      })
      .select('id')
      .single();

    if (insertado?.id) {
      payloadCompleto.id = insertado.id;
    }

    const nuevasUsadas = (perfil.consultas_usadas || 0) + 1;
    await supabase
      .from('perfiles_usuario')
      .update({ consultas_usadas: nuevasUsadas })
      .eq('id', user.id);

    payloadCompleto.perfil_actualizado = {
      ...perfil,
      consultas_usadas: nuevasUsadas,
    };

    return NextResponse.json(payloadCompleto);
  } catch (error: any) {
    console.error('Error en motor ComercIA+:', error);
    const mensajeError =
      error?.status === 503 || error?.message?.includes('high demand')
        ? 'Alta demanda temporal en Google AI. Intenta nuevamente en unos segundos.'
        : `Detalle técnico: ${error?.message || JSON.stringify(error)}`;

    return NextResponse.json({ error: mensajeError }, { status: 500 });
  }
}