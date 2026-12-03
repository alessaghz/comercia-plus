import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';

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
    const archivoFactura = formData.get('factura') as File | null;
    const archivoCoo = formData.get('certificadoOrigen') as File | null;
    const carpetaRaw = (formData.get('carpeta') as string) || '';
    const carpetaLimpia = carpetaRaw.trim().slice(0, 60) || null;
    const notas = ((formData.get('notas') as string) || '').trim();

    if (!archivoFactura || archivoFactura.size === 0) {
      return NextResponse.json(
        { error: 'Por favor adjunta la Factura Comercial (PDF o imagen) para clasificar sus partidas.' },
        { status: 400 }
      );
    }

    const pesoTotal = archivoFactura.size + (archivoCoo?.size || 0);
    if (pesoTotal > 4.2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Los archivos superan 4.2 MB en conjunto. Comprime el PDF antes de subirlo.' },
        { status: 413 }
      );
    }

    const facturaBuffer = Buffer.from(await archivoFactura.arrayBuffer());
    const contenidos: any[] = [
      'FACTURA COMERCIAL A CLASIFICAR (puede estar en español, inglés, chino u otro idioma):',
      {
        inlineData: {
          data: facturaBuffer.toString('base64'),
          mimeType: archivoFactura.type || 'application/pdf',
        },
      },
    ];

    if (archivoCoo && archivoCoo.size > 0) {
      const cooBuffer = Buffer.from(await archivoCoo.arrayBuffer());
      contenidos.push('CERTIFICADO DE ORIGEN (C.O.O.) ADJUNTO PARA VALIDAR PREFERENCIAS POR PARTIDA:');
      contenidos.push({
        inlineData: {
          data: cooBuffer.toString('base64'),
          mimeType: archivoCoo.type || 'application/pdf',
        },
      });
    }

    const contextoNotas = notas ? `\nNotas adicionales del importador: "${notas}"` : '';
    contenidos.push(
      `Clasifica todas las mercancías de la factura comercial para importación en México (LIGIE / TIGIE 2026), agrupando artículos homogéneos y cruzando el país de origen contra el Certificado de Origen si existe.${contextoNotas}`
    );

    const systemInstruction = `
Eres un Perito Clasificador Aduanal mexicano experto en la LIGIE / TIGIE 2026 (7ma Enmienda) y Tratados Comerciales de México (T-MEC, TLCUEM, AAE México-Japón, TIPAT, Alianza del Pacífico).

Tu tarea es analizar la FACTURA COMERCIAL adjunta (y el Certificado de Origen si fue adjuntado o viene incluido dentro del mismo PDF) y generar una Pre-Clasificación Arancelaria Multi-Partida lista para revisión aduanal.

REGLAS ESTRICTAS:
1. SOPORTE MULTILINGÜE: Si la factura viene en inglés, chino (simplificado/tradicional), japonés, coreano, alemán o italiano, interprétala con precisión técnica y entrega TODAS las descripciones, sustentos y alertas en español técnico aduanero mexicano, conservando SKUs/estilos originales. Reporta el idioma en "idioma_detectado".
2. AGRUPACIÓN INTELIGENTE (NO REPETIR RENGLONES IDÉNTICOS):
   - Agrupa en una sola partida de clasificación los renglones que compartan la misma naturaleza merceológica, fracción LIGIE y mismo país de origen (ej. varios colores de la misma tela 100% lana virgen origen US van en 1 partida sumando cantidades y valor; varias tallas de etiquetas tejidas de poliéster origen CN van en 1 partida).
   - NUNCA mezcles en el mismo grupo mercancías con distinto país de origen (ej. etiquetas origen US y etiquetas origen CN DEBEN ir en partidas separadas para distinguir T-MEC vs. tarifa general).
   - Máximo 25 grupos de clasificación cubriendo el 100% del valor facturado.
3. CLASIFICACIÓN LIGIE MÉXICO (8 DÍGITOS + NICO 2 DÍGITOS):
   - Asigna la fracción mexicana exacta de la TIGIE 2026 ("XXXX.XX.XX") y NICO ("XX"), NO copies ciegamente códigos HTS estadounidenses o chinos si difieren en los últimos 2 dígitos de México.
4. CRUCE DE ORIGEN Y TRATADOS (C.O.O.):
   - Revisa tanto el archivo C.O.O. adjunto como posibles páginas de Certificación de Origen dentro del PDF de la factura.
   - - Marca "aplica_tratado": true y "tratado_aplicable": "T-MEC (0%)" (o el tratado correspondiente) cuando el país de origen, descripción y código HTS del grupo estén amparados en un C.O.O. adjunto.
   - CRITERIO DE FECHAS T-MEC (BLANKET PERIOD): En T-MEC, el periodo global (Blanket Period) cubre la fecha de importación/entrada a México (pedimento), NO necesariamente la fecha de factura o embarque en origen. Si la fecha de factura es unos días anterior al inicio del Blanket Period (por tiempo de tránsito hacia frontera), SÍ marca "aplica_tratado": true para las partidas cubiertas y solo agrega una nota breve en "alerta_partida" indicando verificar que la fecha de entrada en pedimento caiga dentro del Blanket Period. Solo marca "aplica_tratado": false si el SKU/HTS NO aparece listado en el C.O.O. (ej. INT00020) o si el país de origen no tiene TLC (ej. CN, JP).
   - Para mercancías origen China (CN) u otros países sin TLC con México, "aplica_tratado" DEBE ser false y "tratado_aplicable": "Tarifa General".
5. Responde ÚNICAMENTE con JSON válido (sin markdown):
{
  "idioma_detectado": "Inglés | Chino | Español | Japonés | etc.",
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
    "tratado_detectado": "T-MEC (USMCA) | TLCUEM | No adjunto | etc.",
    "vigencia": "",
    "estatus_validez": "Válido | Revisar | No adjunto",
    "observaciones": ""
  },
  "partidas": [
    {
      "numero_grupo": 1,
      "skus_incluidos": "Ej. D1L00539, D1L00802 (5 estilos)",
      "descripcion_es": "Descripción técnica clara en español (material, composición, uso)",
      "pais_origen": "US | CN | JP | DE | etc.",
      "cantidad_total": 0,
      "unidad_comercial": "YD | EA | PCS | KG | etc.",
      "valor_total": 0,
      "hts_origen": "EXACTAMENTE UN SOLO código HTS de la factura (PROHIBIDO usar '/' o listar 2 códigos; si hay otro HTS, crea otra fila en partidas)",
      "fraccion_sugerida": "XXXX.XX.XX",
      "nico_sugerido": "00",
      "sustento_breve": "RGI / Nota aplicable en 1 línea",
      "confianza": "Alto | Medio | Bajo",
      "aplica_tratado": false,
      "tratado_aplicable": "Etiqueta corta (máx. 3 palabras): T-MEC (0%) | T-MEC (Revisar C.O.O.) | Tarifa General",
      "alerta_partida": "Alerta breve (ej. Padrón Textil, NOM-004, convertir YD a M2) o cadena vacía"
    }
  ],
  "observaciones_generales": [
    "Observación clave 1 sobre la factura (ej. falta Incoterm, conversiones UMT, partidas chinas sujetas a IGI general)"
  ]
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

    // Respaldo por subpartida (6 dígitos) para las que no coincidieron exacto en 8 dígitos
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

      if (validadoExacto) validadosTigie++;

      const valorPartida = aNumero(p?.valor_total);
      const aplicaTratado = Boolean(p?.aplica_tratado);
      if (aplicaTratado) {
        partidasConTratado++;
        valorConTratado += valorPartida;
      } else {
        partidasTarifaGeneral++;
        valorTarifaGeneral += valorPartida;
      }

      const nomsOficiales = (filaOficial?.regulaciones_nom || [])
        .map((n) => n.norma_referencia)
        .filter((n): n is string => Boolean(n && n.trim()));

      return {
        numero_grupo: p?.numero_grupo || idx + 1,
        skus_incluidos: String(p?.skus_incluidos || '').trim(),
        descripcion_es: String(p?.descripcion_es || '').trim(),
        pais_origen: String(p?.pais_origen || 'N/D').trim().toUpperCase(),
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
        confianza: validadoExacto ? (p?.confianza || 'Alto') : 'Medio',
        aplica_tratado: aplicaTratado,
        tratado_aplicable: String(
          p?.tratado_aplicable || (aplicaTratado ? 'Preferencial' : 'Tarifa General')
        ).trim(),
        alerta_partida: String(p?.alerta_partida || '').trim(),
      };
    });

    const datosFactura = iaData?.datos_factura || {};
    const totalCalculado = partidasEnriquecidas.reduce((acc, p) => acc + p.valor_total, 0);
    const totalFactura = aNumero(datosFactura.total_factura) || Number(totalCalculado.toFixed(2));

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
        presente: Boolean(archivoCoo),
        tratado_detectado: 'No adjunto',
        vigencia: '',
        estatus_validez: 'No adjunto',
        observaciones: '',
      },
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
        factura: archivoFactura.name,
        certificado_origen: archivoCoo?.name || null,
      },
    };

    // Guardar en historial_clasificaciones (sin migraciones SQL adicionales)
    const numFact = payloadCompleto.datos_factura.numero_factura;
    const prov = payloadCompleto.datos_factura.proveedor;
    const archivosEtiqueta = [
      archivoFactura.name,
      archivoCoo ? `C.O.O.: ${archivoCoo.name}` : null,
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

    // Descontar 1 consulta al usuario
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