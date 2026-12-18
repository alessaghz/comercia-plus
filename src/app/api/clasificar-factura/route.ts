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

interface PerfilUsuario {
  id: string;
  email: string | null;
  plan: string;
  limite_consultas: number;
  consultas_usadas: number;
}

interface FilaTigie {
  capitulo: string;
  partida: string;
  subpartida: string;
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

async function llamarGeminiJSON(contents: any[], systemInstruction: string): Promise<any> {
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
            temperature: 0.1,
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

function aNumero(val: any): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string') {
    const limpio = val.replace(/[^0-9.-]/g, '');
    const n = parseFloat(limpio);
    return Number.isNaN(n) ? 0 : n;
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

function extraerTextoExcel(buffer: Buffer, nombreArchivo: string, etiqueta: string): string {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const partes: string[] = [`ARCHIVO EXCEL/CSV DE ${etiqueta} (${nombreArchivo}):`];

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

export async function POST(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Debes iniciar sesión para clasificar facturas.' },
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
    const archivosFactura = formData
      .getAll('factura')
      .filter((item): item is File => item instanceof File && item.size > 0);
    const archivosCoo = formData
      .getAll('certificadoOrigen')
      .filter((item): item is File => item instanceof File && item.size > 0);

    const carpetaRaw = (formData.get('carpeta') as string) || '';
    const carpetaLimpia = carpetaRaw.trim().slice(0, 60) || null;
    const notas = ((formData.get('notas') as string) || '').trim();

    if (archivosFactura.length === 0) {
      return NextResponse.json(
        { error: 'Adjunta al menos una Factura Comercial (PDF, Excel o imagen) para clasificar sus partidas.' },
        { status: 400 }
      );
    }

    const pesoTotal =
      archivosFactura.reduce((acc, f) => acc + f.size, 0) +
      archivosCoo.reduce((acc, f) => acc + f.size, 0);

    if (pesoTotal > 4.2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Los archivos superan 4.2 MB en conjunto. Comprime el PDF antes de subirlo.' },
        { status: 413 }
      );
    }

    const contenidos: any[] = [
      'FACTURA(S) COMERCIAL(ES) A CLASIFICAR (puede venir en cualquier idioma y en PDF, imagen o Excel/CSV):',
    ];

    for (const file of archivosFactura) {
      const buf = Buffer.from(await file.arrayBuffer());
      if (esArchivoExcelOCsv(file)) {
        contenidos.push(extraerTextoExcel(buf, file.name, 'FACTURA COMERCIAL'));
      } else {
        contenidos.push({
          inlineData: {
            data: buf.toString('base64'),
            mimeType: file.type || 'application/pdf',
          },
        });
      }
    }

    if (archivosCoo.length > 0) {
      contenidos.push('CERTIFICADO(S) DE ORIGEN (C.O.O.) ADJUNTO(S) PARA VALIDAR PREFERENCIAS POR PARTIDA:');
      for (const cooFile of archivosCoo) {
        const cooBuf = Buffer.from(await cooFile.arrayBuffer());
        if (esArchivoExcelOCsv(cooFile)) {
          contenidos.push(extraerTextoExcel(cooBuf, cooFile.name, 'CERTIFICADO DE ORIGEN'));
        } else {
          contenidos.push({
            inlineData: {
              data: cooBuf.toString('base64'),
              mimeType: cooFile.type || 'application/pdf',
            },
          });
        }
      }
    }

    const contextoNotas = notas ? `\nNotas: "${notas}"` : '';
    contenidos.push(
      `Clasifica todas las mercancías para importación en México (LIGIE / TIGIE 2026), agrupando artículos homogéneos con mismo origen/fracción, cruzando contra C.O.O. si existe y evaluando el semáforo preventivo de "riesgo_legal" consolidado.${contextoNotas}`
    );

    const systemInstruction = `
Perito clasificador aduanal experto en LIGIE / TIGIE 2026 y Tratados Comerciales de México (T-MEC, TLCUEM, CPTPP, Alianza del Pacífico, AAE México-Japón, etc.).

REGLAS:
1. Traduce internamente cualquier idioma (EN, ZH, JA, KO, DE, IT, etc.) y responde TODO en español técnico aduanero mexicano, conservando SKUs/estilos. Indica "idioma_detectado".
2. Agrupa en una partida renglones de igual naturaleza, fracción LIGIE y país de origen (sumando cantidad y valor). NUNCA mezcles distinto país de origen en el mismo grupo. Máx. 25 grupos cubriendo el 100% del valor.
3. Asigna fracción mexicana ("XXXX.XX.XX") y NICO ("XX") de TIGIE 2026; no copies ciegamente HTS extranjeros.
4. C.O.O. / Tratados: Marca "aplica_tratado": true solo si el origen y SKU/HTS están cubiertos en un C.O.O. vigente bajo un tratado REAL de México (NUNCA menciones TLCs inexistentes como México-Corea o México-China). En T-MEC, el Blanket Period aplica a la fecha de entrada a México (pedimento): si la factura es ligeramente anterior por tránsito, pon "aplica_tratado": true y anota verificar fecha de entrada en "alerta_partida". Sin TLC vigente o sin cobertura en C.O.O. (ej. CN), pon "aplica_tratado": false y "tratado_aplicable": "Tarifa General".
5. Incluye "riesgo_legal" preventivo consolidado para toda la factura (Verde | Amarillo | Rojo, máx. 2 puntos cortos por rubro):
   - "datos_inexactos" (Anexo 19 / Art. 184-III LA): descripciones genéricas, falta de composición/origen o conversión UMT (ej. YD a M2/KG).
   - "omision_contribuciones_cc" (Art. 176-I y 178-I LA): cuotas compensatorias posibles (ej. China/Asia en textil, calzado, acero, cerámica), precios estimados o aplicación indebida de TLC.
   - "incumplimiento_rrnas" (Art. 176-II, 178-IV y 151-II LA): NOMs comerciales (2%–10%) o permisos previos/COFEPRIS/SEMARNAT/padrones sectoriales ("riesgo_pama": true, 70%–100%).
6. Sé conciso y directo (1 línea por sustento/alerta).

Responde ÚNICAMENTE con JSON válido:
{
  "idioma_detectado": "Inglés | Chino | Español | etc.",
  "datos_factura": {
    "numero_factura": "",
    "fecha_factura": "",
    "proveedor": "",
    "importador": "",
    "incoterm": "",
    "moneda": "USD",
    "total_factura": 0,
    "total_renglones_originales": 0
  },
  "analisis_coo": {
    "presente": false,
    "tratado_detectado": "",
    "vigencia": "",
    "estatus_validez": "",
    "observaciones": ""
  },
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
  },
  "partidas": [
    {
      "numero_grupo": 1,
      "skus_incluidos": "",
      "descripcion_es": "",
      "pais_origen": "US | CN | etc.",
      "cantidad_total": 0,
      "unidad_comercial": "YD | EA | PCS | KG | etc.",
      "valor_total": 0,
      "hts_origen": "UN SOLO código HTS (sin '/')",
      "fraccion_sugerida": "XXXX.XX.XX",
      "nico_sugerido": "00",
      "sustento_breve": "",
      "confianza": "Alto | Medio | Bajo",
      "aplica_tratado": false,
      "tratado_aplicable": "T-MEC (0%) | Tarifa General",
      "alerta_partida": ""
    }
  ],
  "observaciones_generales": []
}
`;

    const iaData = await llamarGeminiJSON(contenidos, systemInstruction);

    // =========================================================================
    // VALIDACIÓN DETERMINÍSTICA CONTRA TIGIE 2026 EN SUPABASE (0 TOKENS)
    // =========================================================================
    const partidasIA: any[] = Array.isArray(iaData?.partidas) ? iaData.partidas : [];

    const fracciones8 = Array.from(
      new Set(
        partidasIA
          .map((p) => String(p?.fraccion_sugerida || '').replace(/\D/g, '').slice(0, 8))
          .filter((f) => f.length === 8)
      )
    );

    const mapaFracciones = new Map<string, FilaTigie[]>();
    if (fracciones8.length > 0) {
      const { data: filasExactas } = await supabase
        .from('tigie_catalogo')
        .select(`
          capitulo, partida, subpartida, fraccion, nico,
          descripcion, arancel_importacion, arancel_texto, unidad_medida,
          regulaciones_nom (tipo_regulacion, norma_referencia, descripcion_cumplimiento)
        `)
        .in('fraccion', fracciones8);

      for (const fila of (filasExactas || []) as FilaTigie[]) {
        if (!mapaFracciones.has(fila.fraccion)) mapaFracciones.set(fila.fraccion, []);
        mapaFracciones.get(fila.fraccion)!.push(fila);
      }
    }

    const subpartidasFaltantes = Array.from(
      new Set(
        fracciones8
          .filter((f) => !mapaFracciones.has(f))
          .map((f) => f.slice(0, 6))
      )
    );

    const mapaSubpartidas = new Map<string, FilaTigie[]>();
    if (subpartidasFaltantes.length > 0) {
      const { data: filasSub } = await supabase
        .from('tigie_catalogo')
        .select(`
          capitulo, partida, subpartida, fraccion, nico,
          descripcion, arancel_importacion, arancel_texto, unidad_medida,
          regulaciones_nom (tipo_regulacion, norma_referencia, descripcion_cumplimiento)
        `)
        .in('subpartida', subpartidasFaltantes)
        .limit(200);

      for (const fila of (filasSub || []) as FilaTigie[]) {
        if (!mapaSubpartidas.has(fila.subpartida)) mapaSubpartidas.set(fila.subpartida, []);
        mapaSubpartidas.get(fila.subpartida)!.push(fila);
      }
    }

    let validadosTigie = 0;
    let partidasConTratado = 0;
    let partidasTarifaGeneral = 0;
    let valorConTratado = 0;
    let valorTarifaGeneral = 0;

    // Acumuladores determinísticos para el Semáforo de Riesgo Legal
    let sinCoincidenciaTigie = 0;
    let soloSubpartidaCount = 0;
    let confianzaBajaCount = 0;
    let sinOrigenCount = 0;
    const partidasSensiblesCC: string[] = [];
    const nomsDetectadasSet = new Set<string>();
    let hayRegulacionPamaBD = false;

    const regexPama = /cofepris|semarnat|sader|senasica|sedena|permiso\s*previo|aviso\s*autom|padr[oó]n|sanitar|zoosanitar|fitosanitar|cuota|cupo/i;

    const partidasEnriquecidas = partidasIA.map((p, idx) => {
      const f8 = String(p?.fraccion_sugerida || '').replace(/\D/g, '').slice(0, 8);
      const n2 = String(p?.nico_sugerido || '00').replace(/\D/g, '').slice(-2).padStart(2, '0');
      const n10 = `${f8}${n2}`;

      let filaOficial: FilaTigie | undefined;
      let validadoExacto = false;

      const candidatosExactos = mapaFracciones.get(f8);
      if (candidatosExactos && candidatosExactos.length > 0) {
        filaOficial = candidatosExactos.find((c) => c.nico === n10) || candidatosExactos[0];
        validadoExacto = true;
      } else if (f8.length === 8) {
        const candidatosSub = mapaSubpartidas.get(f8.slice(0, 6));
        if (candidatosSub && candidatosSub.length > 0) {
          filaOficial = candidatosSub[0];
        }
      }

      if (validadoExacto) {
        validadosTigie++;
      } else if (filaOficial) {
        soloSubpartidaCount++;
      } else {
        sinCoincidenciaTigie++;
      }

      const valorPartida = aNumero(p?.valor_total);
      const aplicaTratado = Boolean(p?.aplica_tratado);
      if (aplicaTratado) {
        partidasConTratado++;
        valorConTratado += valorPartida;
      } else {
        partidasTarifaGeneral++;
        valorTarifaGeneral += valorPartida;
      }

      const paisOrigen = String(p?.pais_origen || 'N/D').trim().toUpperCase();
      if (!paisOrigen || paisOrigen === 'N/D' || paisOrigen === 'DESCONOCIDO') {
        sinOrigenCount++;
      }

      const confianzaFinal = validadoExacto ? (p?.confianza || 'Alto') : 'Medio';
      if (String(confianzaFinal).toLowerCase().includes('bajo')) {
        confianzaBajaCount++;
      }

      const capituloPartida = (filaOficial?.capitulo || f8.slice(0, 2)).padStart(2, '0');
      const esOrigenChina = paisOrigen === 'CN' || paisOrigen === 'CHN' || paisOrigen.includes('CHINA');
      if (esOrigenChina && CAPITULOS_CUOTA_COMPENSATORIA.has(capituloPartida)) {
        const fraccMostrar = filaOficial ? formatearFraccion(filaOficial.fraccion) : (p?.fraccion_sugerida || f8);
        partidasSensiblesCC.push(`Grupo ${p?.numero_grupo || idx + 1} (${fraccMostrar}, origen ${paisOrigen})`);
      }

      const regulacionesBD = filaOficial?.regulaciones_nom || [];
      const nomsOficiales: string[] = [];
      for (const reg of regulacionesBD) {
        if (reg.norma_referencia && reg.norma_referencia.trim()) {
          nomsOficiales.push(reg.norma_referencia.trim());
          nomsDetectadasSet.add(reg.norma_referencia.trim());
        }
        if (regexPama.test(`${reg.norma_referencia || ''} ${reg.tipo_regulacion || ''} ${reg.descripcion_cumplimiento || ''}`)) {
          hayRegulacionPamaBD = true;
        }
      }

      const alertaPartida = String(p?.alerta_partida || '').trim();
      if (alertaPartida && regexPama.test(alertaPartida)) {
        hayRegulacionPamaBD = true;
      }

      return {
        numero_grupo: p?.numero_grupo || idx + 1,
        skus_incluidos: String(p?.skus_incluidos || '').trim(),
        descripcion_es: String(p?.descripcion_es || '').trim(),
        pais_origen: paisOrigen,
        cantidad_total: aNumero(p?.cantidad_total),
        unidad_comercial: String(p?.unidad_comercial || '').trim(),
        valor_total: valorPartida,
        hts_origen: String(p?.hts_origen || '').trim(),
        fraccion: filaOficial ? formatearFraccion(filaOficial.fraccion) : (p?.fraccion_sugerida || 'Por validar'),
        nico: filaOficial ? filaOficial.nico.slice(-2) : n2,
        descripcion_tigie: filaOficial?.descripcion || '',
        arancel_igi_general: filaOficial ? formatearIgiOficial(filaOficial) : 'Por validar',
        unidad_medida_tigie: filaOficial?.unidad_medida || 'N/D',
        noms_tigie: nomsOficiales,
        validado_tigie: validadoExacto,
        sugerencia_subpartida: !validadoExacto && Boolean(filaOficial),
        sustento_breve: String(p?.sustento_breve || '').trim(),
        confianza: confianzaFinal,
        aplica_tratado: aplicaTratado,
        tratado_aplicable: String(
          p?.tratado_aplicable || (aplicaTratado ? 'Preferencial' : 'Tarifa General')
        ).trim(),
        alerta_partida: alertaPartida,
      };
    });

    const datosFactura = iaData?.datos_factura || {};
    const totalCalculado = partidasEnriquecidas.reduce((acc, p) => acc + p.valor_total, 0);
    const totalFactura = aNumero(datosFactura.total_factura) || Number(totalCalculado.toFixed(2));

    // =========================================================================
    // REFUERZO DETERMINÍSTICO DEL SEMÁFORO DE RIESGO LEGAL CONSOLIDADO (0 TOKENS)
    // =========================================================================
    const rlRaw = iaData?.riesgo_legal || {};
    const cooEstatusLower = String(iaData?.analisis_coo?.estatus_validez || '').toLowerCase();

    // 1. Datos Inexactos (Anexo 19 RGCE / Art. 184-III y 185-II LA)
    let nivelDatos = normalizarNivel(rlRaw?.datos_inexactos?.nivel);
    const puntosDatos: string[] = Array.isArray(rlRaw?.datos_inexactos?.puntos_preventivos)
      ? [...rlRaw.datos_inexactos.puntos_preventivos]
      : [];

    if (sinCoincidenciaTigie > 0 || confianzaBajaCount > 0) {
      nivelDatos = elevarNivel(nivelDatos, 'Rojo');
      if (sinCoincidenciaTigie > 0) {
        puntosDatos.unshift(`${sinCoincidenciaTigie} grupo(s) sin coincidencia directa en TIGIE 2026: validar fracción antes de capturar pedimento.`);
      }
    } else if (soloSubpartidaCount > 0 || sinOrigenCount > 0) {
      nivelDatos = elevarNivel(nivelDatos, 'Amarillo');
      if (soloSubpartidaCount > 0) {
        puntosDatos.push(`${soloSubpartidaCount} grupo(s) con sugerencia por subpartida: confirmar fracción y NICO exactos.`);
      }
      if (sinOrigenCount > 0) {
        puntosDatos.push(`${sinOrigenCount} grupo(s) sin país de origen explícito en factura.`);
      }
    }

    if (totalFactura > 0 && Math.abs(totalCalculado - totalFactura) > Math.max(10, totalFactura * 0.02)) {
      nivelDatos = elevarNivel(nivelDatos, 'Amarillo');
      puntosDatos.push(
        `Diferencia entre suma de partidas ($${totalCalculado.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) y total factura ($${totalFactura.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`
      );
    }

    // 2. Omisión de Impuestos y Cuotas Compensatorias (Art. 176-I y 178-I LA)
    let nivelOmision = normalizarNivel(rlRaw?.omision_contribuciones_cc?.nivel);
    const puntosOmision: string[] = Array.isArray(rlRaw?.omision_contribuciones_cc?.puntos_preventivos)
      ? [...rlRaw.omision_contribuciones_cc.puntos_preventivos]
      : [];
    let aplicaCC = Boolean(rlRaw?.omision_contribuciones_cc?.aplica_cuota_compensatoria_posible);

    if (partidasSensiblesCC.length > 0) {
      aplicaCC = true;
      nivelOmision = elevarNivel(nivelOmision, 'Amarillo');
      puntosOmision.push(
        `Validar Cuotas Compensatorias vigentes en DOF para: ${partidasSensiblesCC.slice(0, 3).join(', ')}.`
      );
    }

    if (partidasConTratado > 0 && partidasTarifaGeneral > 0) {
      nivelOmision = elevarNivel(nivelOmision, 'Amarillo');
      if (!puntosOmision.some((p) => p.toLowerCase().includes('origen'))) {
        puntosOmision.push(
          `Factura con orígenes mixtos (${partidasConTratado} grupos TLC vs. ${partidasTarifaGeneral} Tarifa General): segregar partidas en pedimento.`
        );
      }
    }

    if (archivosCoo.length > 0 && partidasConTratado > 0 && cooEstatusLower.includes('inválid')) {
      nivelOmision = elevarNivel(nivelOmision, 'Rojo');
      puntosOmision.unshift('El C.O.O. adjunto presenta observaciones de validez: no aplicar preferencia arancelaria sin corrección.');
    }

    // 3. Incumplimiento de RRNAs y NOMs (Art. 176-II, 178-IV y 151-II LA - PAMA)
    let nivelRrnas = normalizarNivel(rlRaw?.incumplimiento_rrnas?.nivel);
    const puntosRrnas: string[] = Array.isArray(rlRaw?.incumplimiento_rrnas?.puntos_preventivos)
      ? [...rlRaw.incumplimiento_rrnas.puntos_preventivos]
      : [];
    let riesgoPama = Boolean(rlRaw?.incumplimiento_rrnas?.riesgo_pama) || hayRegulacionPamaBD;

    if (riesgoPama) {
      nivelRrnas = elevarNivel(nivelRrnas, 'Rojo');
    } else if (nomsDetectadasSet.size > 0) {
      nivelRrnas = elevarNivel(nivelRrnas, 'Amarillo');
    }

    if (nomsDetectadasSet.size > 0 && puntosRrnas.length === 0) {
      const listaNoms = Array.from(nomsDetectadasSet).slice(0, 4).join(', ');
      puntosRrnas.push(`Acreditar cumplimiento o exención (ej. ENOM) para: ${listaNoms}.`);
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

    const nombresFacturas = archivosFactura.map((f) => f.name).join(', ');
    const nombresCoos = archivosCoo.map((f) => f.name).join(', ');

    const payloadCompleto: any = {
      tipo_dictamen: 'factura_multipartida',
      idioma_detectado: String(iaData?.idioma_detectado || 'Español').trim(),
      carpeta: carpetaLimpia,
      datos_factura: {
        numero_factura: String(datosFactura.numero_factura || 'Sin número').trim(),
        fecha_factura: String(datosFactura.fecha_factura || '').trim(),
        proveedor: String(datosFactura.proveedor || 'Proveedor extranjero').trim(),
        importador: String(datosFactura.importador || '').trim(),
        incoterm: String(datosFactura.incoterm || '').trim(),
        moneda: String(datosFactura.moneda || 'USD').trim(),
        total_factura: totalFactura,
        total_renglones_originales: aNumero(datosFactura.total_renglones_originales) || partidasEnriquecidas.length,
      },
      analisis_coo: iaData?.analisis_coo || {
        presente: archivosCoo.length > 0,
        tratado_detectado: 'No adjunto',
        vigencia: '',
        estatus_validez: 'No adjunto',
        observaciones: '',
      },
      riesgo_legal: riesgoLegalNormalizado,
      resumen: {
        total_partidas: partidasEnriquecidas.length,
        validados_tigie: validadosTigie,
        partidas_con_tratado: partidasConTratado,
        partidas_tarifa_general: partidasTarifaGeneral,
        valor_con_tratado: Number(valorConTratado.toFixed(2)),
        valor_tarifa_general: Number(valorTarifaGeneral.toFixed(2)),
      },
      partidas: partidasEnriquecidas,
      observaciones_generales: Array.isArray(iaData?.observaciones_generales)
        ? iaData.observaciones_generales.filter((o: any) => typeof o === 'string' && o.trim() !== '')
        : [],
      archivos_analizados: {
        factura: nombresFacturas,
        certificado_origen: nombresCoos || null,
      },
    };

    const numFact = payloadCompleto.datos_factura.numero_factura;
    const prov = payloadCompleto.datos_factura.proveedor;
    const archivosEtiqueta = [
      nombresFacturas,
      nombresCoos ? `C.O.O.: ${nombresCoos}` : null,
    ]
      .filter(Boolean)
      .join(' + ');

    const { data: insertado } = await supabase
      .from('historial_clasificaciones')
      .insert({
        user_id: user.id,
        carpeta: carpetaLimpia,
        descripcion_usuario: `Factura ${numFact} · ${prov} (${partidasEnriquecidas.length} partidas clasificadas)`,
        archivo_adjunto: archivosEtiqueta,
        fraccion: 'FACTURA',
        nico: 'MP',
        descripcion_oficial: `Pre-clasificación multi-partida (${validadosTigie}/${partidasEnriquecidas.length} vigentes TIGIE 2026)`,
        arancel_igi: `${partidasConTratado} TLC / ${partidasTarifaGeneral} Gen`,
        unidad_medida: payloadCompleto.datos_factura.moneda,
        analisis_merceologico: payloadCompleto.observaciones_generales.join(' '),
        fundamento_ligie: 'Pre-clasificación arancelaria de factura comercial validada contra TIGIE 2026.',
        noms_aplicables: payloadCompleto,
        nivel_confianza: validadosTigie === partidasEnriquecidas.length ? 'Alto' : 'Medio',
        alertas_riesgo: payloadCompleto.observaciones_generales[0] || '',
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

    return NextResponse.json({
      ...payloadCompleto,
      perfil_actualizado: {
        ...perfil,
        consultas_usadas: nuevasUsadas,
      },
    });
  } catch (error: any) {
    console.error('Error en Clasificador de Factura:', error);
    const mensajeError =
      error?.status === 503 || error?.message?.includes('high demand')
        ? 'Alta demanda temporal en Google AI. Intenta nuevamente en unos segundos.'
        : `Detalle técnico: ${error?.message || JSON.stringify(error)}`;

    return NextResponse.json({ error: mensajeError }, { status: 500 });
  }
}