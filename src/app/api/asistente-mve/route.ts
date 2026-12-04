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
  // 1. Quitar bloques markdown (```json ... ```) si el modelo los incluyó
  let limpio = textoRaw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // 2. Aislar el objeto JSON principal { ... }
  const inicio = limpio.indexOf('{');
  const fin = limpio.lastIndexOf('}');
  if (inicio !== -1 && fin !== -1 && fin > inicio) {
    limpio = limpio.slice(inicio, fin + 1);
  }

  // 3. Intento directo
  try {
    return JSON.parse(limpio);
  } catch {
    // 4. Eliminar comas sobrantes antes de } o ]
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

function aNumero(val: any): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string') {
    const limpio = val.replace(/[^0-9.-]/g, '');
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

function calcularResumenMVE(mve: any, tcFallback = 19.5) {
  const montoFactura = aNumero(mve?.precio_pago?.monto_factura);
  const inc = mve?.incrementables || {};
  const dec = mve?.decrementables || {};

  const totalIncrementables =
    aNumero(inc.flete_internacional) +
    aNumero(inc.seguro) +
    aNumero(inc.embalajes_envases) +
    aNumero(inc.carga_descarga_manejo) +
    aNumero(inc.comisiones_corretaje) +
    aNumero(inc.regalias_licencias) +
    aNumero(inc.otros_incrementables);

  const totalDecrementables =
    aNumero(dec.flete_posterior_mexico) +
    aNumero(dec.seguro_posterior_mexico) +
    aNumero(dec.gastos_instalacion_armado) +
    aNumero(dec.contribuciones_incluidas) +
    aNumero(dec.otros_decrementables);

  const tcFinal = aNumero(mve?.datos_generales?.tipo_cambio) || tcFallback;
  const valorAduanaMoneda = Math.max(0, montoFactura + totalIncrementables - totalDecrementables);
  const valorAduanaMxn = Number((valorAduanaMoneda * tcFinal).toFixed(2));

  return {
    monto_factura: montoFactura,
    total_incrementables: totalIncrementables,
    total_decrementables: totalDecrementables,
    valor_aduana_moneda: valorAduanaMoneda,
    valor_aduana_mxn: valorAduanaMxn,
    tipo_cambio: tcFinal,
  };
}

export async function GET(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const { data, error } = await supabase
      .from('historial_mve')
      .select('*')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    return NextResponse.json({ historial: data || [] });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// Guardar hoja manual o actualizar cambios editados (0 tokens)
export async function PUT(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const body = await request.json();
    const id = body?.id || null;
    const datosMve = body?.datos_mve;
    const carpetaLimpia =
      typeof body?.carpeta === 'string'
        ? body.carpeta.trim().slice(0, 60) || null
        : typeof datosMve?.carpeta === 'string'
          ? datosMve.carpeta.trim().slice(0, 60) || null
          : null;

    if (!datosMve || typeof datosMve !== 'object') {
      return NextResponse.json({ error: 'Faltan los datos de la MVE.' }, { status: 400 });
    }

    const resumen = calcularResumenMVE(datosMve);
    const dg = datosMve.datos_generales || {};
    const payloadLimpio = {
      ...datosMve,
      carpeta: carpetaLimpia,
      resumen_calculo: {
        monto_factura: resumen.monto_factura,
        total_incrementables: resumen.total_incrementables,
        total_decrementables: resumen.total_decrementables,
        valor_aduana_moneda: resumen.valor_aduana_moneda,
        valor_aduana_mxn: resumen.valor_aduana_mxn,
      },
    };

    const registro = {
      carpeta: carpetaLimpia,
      numero_factura: String(dg.numero_factura || '').trim() || 'Sin factura',
      proveedor_razon_social: String(dg.proveedor_razon_social || '').trim() || null,
      importador_rfc: String(dg.importador_rfc || '').trim() || null,
      incoterm: String(dg.incoterm || '').trim() || null,
      moneda: String(dg.moneda || 'USD').trim() || 'USD',
      valor_aduana_mxn: resumen.valor_aduana_mxn,
      archivo_factura: datosMve?.archivos_analizados?.factura || null,
      archivo_transporte: datosMve?.archivos_analizados?.transporte || null,
      datos_mve: payloadLimpio,
      updated_at: new Date().toISOString(),
    };

    if (id) {
      const { data, error } = await supabase
        .from('historial_mve')
        .update(registro)
        .eq('id', id)
        .eq('user_id', user.id)
        .select('id')
        .single();

      if (error) throw error;
      return NextResponse.json({ ok: true, id: data?.id || id, carpeta: carpetaLimpia });
    }

    const { data, error } = await supabase
      .from('historial_mve')
      .insert({
        user_id: user.id,
        ...registro,
      })
      .select('id')
      .single();

    if (error) throw error;
    return NextResponse.json({ ok: true, id: data?.id, carpeta: carpetaLimpia });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo guardar la MVE.' },
      { status: 500 }
    );
  }
}

// Asignar o cambiar carpeta rápidamente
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
      return NextResponse.json({ error: 'Falta el ID de la MVE.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('historial_mve')
      .update({ carpeta: carpetaLimpia || null, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;
    return NextResponse.json({ ok: true, id, carpeta: carpetaLimpia || null });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo actualizar la carpeta.' },
      { status: 500 }
    );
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
      return NextResponse.json({ error: 'Falta el ID de la MVE a eliminar.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('historial_mve')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;
    return NextResponse.json({ ok: true, id });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo eliminar la MVE.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Debes iniciar sesión para usar el Asistente de MVE.' },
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
    const archivoTransporte = formData.get('transporte') as File | null;
    const notasUsuario = ((formData.get('notas') as string) || '').trim();
    const carpetaRaw = (formData.get('carpeta') as string) || '';
    const carpetaLimpia = carpetaRaw.trim().slice(0, 60) || null;
    const tipoCambioUsuario = aNumero(formData.get('tipoCambio'));

    if (!archivoFactura || archivoFactura.size === 0) {
      return NextResponse.json(
        { error: 'Por favor adjunta la Factura Comercial o COVE (PDF, Excel o imagen) para pre-llenar la MVE.' },
        { status: 400 }
      );
    }

    const pesoTotal = archivoFactura.size + (archivoTransporte?.size || 0);
    if (pesoTotal > 4.2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Los archivos superan 4 MB en conjunto. Comprime el archivo o sube las páginas principales.' },
        { status: 413 }
      );
    }

    // Obtener tipo de cambio DOF guardado en Supabase como respaldo
    let tcDof = tipoCambioUsuario;
    if (tcDof <= 0) {
      const { data: paramTc } = await supabase
        .from('parametros_aduanales')
        .select('valor')
        .eq('clave', 'TIPO_CAMBIO_DOF')
        .maybeSingle();
      tcDof = aNumero(paramTc?.valor) || 19.5;
    }

    const contenidos: any[] = [];
    const facturaBuffer = Buffer.from(await archivoFactura.arrayBuffer());

    if (esArchivoExcelOCsv(archivoFactura)) {
      contenidos.push(
        extraerTextoExcel(facturaBuffer, archivoFactura.name, 'FACTURA COMERCIAL / COVE')
      );
    } else {
      contenidos.push({
        inlineData: {
          data: facturaBuffer.toString('base64'),
          mimeType: archivoFactura.type || 'application/pdf',
        },
      });
    }

    let tieneTransporte = false;
    if (archivoTransporte && archivoTransporte.size > 0) {
      tieneTransporte = true;
      const transpBuffer = Buffer.from(await archivoTransporte.arrayBuffer());

      if (esArchivoExcelOCsv(archivoTransporte)) {
        contenidos.push(
          extraerTextoExcel(
            transpBuffer,
            archivoTransporte.name,
            'DOCUMENTO DE TRANSPORTE / FLETE / SEGURO'
          )
        );
      } else {
        contenidos.push({
          inlineData: {
            data: transpBuffer.toString('base64'),
            mimeType: archivoTransporte.type || 'application/pdf',
          },
        });
      }
    }

    const contextoNotas = notasUsuario
      ? `\n\nNotas adicionales del importador (úsalas para completar forma de pago, vinculación o incrementables):\n"${notasUsuario}"`
      : '';

    const promptUsuario = tieneTransporte
      ? `Analiza la FACTURA COMERCIAL (primer documento, en PDF/imagen o tabla Excel/CSV) y el DOCUMENTO DE TRANSPORTE / FLETE / SEGURO (segundo documento, en PDF/imagen o tabla Excel/CSV) para pre-llenar la Manifestación de Valor Electrónica (MVE) ante VUCEM.${contextoNotas}`
      : `Analiza la FACTURA COMERCIAL adjunta (en PDF/imagen o tabla Excel/CSV) para pre-llenar la Manifestación de Valor Electrónica (MVE) ante VUCEM.${contextoNotas}`;

    contenidos.push(promptUsuario);

    const systemInstruction = `
Eres un Especialista Senior en Valoración Aduanera en México (Art. 59 fr. III, 64, 65, 66, 68 y 71 de la Ley Aduanera, y Regla 1.5.1 RGCE sobre Manifestación de Valor Electrónica en VUCEM).

Tu tarea es extraer fielmente los datos de la factura comercial (y del documento de transporte/flete si fue adjuntado) para generar una hoja de trabajo lista para capturar la MVE en VUCEM, además de detectar omisiones o riesgos de valoración.

REGLAS ESTRICTAS:
1. NO inventes RFCs, Tax IDs, números de COVE ni importes que no aparezcan en los documentos. Si un dato no aparece, devuelve cadena vacía "" (para texto) o 0 (para números) y señálalo en "alertas_validacion".
2. INCREMENTABLES (Art. 65 LA): Identifica fletes internacionales, seguros, embalajes, gastos de carga/descarga/manejo hasta punto de entrada a México, comisiones de venta o regalías que corran a cargo del importador y NO estén ya incluidos en el precio pagado/por pagar.
3. DECREMENTABLES (Art. 66 LA): Identifica gastos posteriores a la importación (flete interior en México, instalación, impuestos locales) únicamente si vienen incluidos dentro del total facturado (ej. Incoterm DDP o DAP con desglose) y pueden comprobarse documentalmente.
4. COHERENCIA CON INCOTERM:
  - Si es EXW, FCA o FOB y no se adjuntó flete/seguro, crea una alerta "Advertencia" indicando que faltan los incrementables del Art. 65 LA hasta frontera/puerto mexicano.
  - Si es CIF o CIP, recuerda confirmar que el flete y seguro ya están incluidos en el precio para no duplicarlos como incrementables.
  - Si es DDP, recuerda que las contribuciones e impuestos en México deben desglosarse como decrementables si están incluidos en factura.
5. Responde ÚNICAMENTE con JSON válido con esta estructura exacta (sin markdown):
{
  "datos_generales": {
    "importador_razon_social": "",
    "importador_rfc": "",
    "proveedor_razon_social": "",
    "proveedor_tax_id": "",
    "proveedor_pais": "",
    "numero_factura": "",
    "fecha_factura": "AAAA-MM-DD o DD/MM/AAAA",
    "cove_referencia": "",
    "incoterm": "FOB | CIF | EXW | DAP | FCA | DDP | etc.",
    "moneda": "USD",
    "tipo_cambio": ${tcDof},
    "metodo_valoracion": "Valor de Transacción (Art. 64 LA)",
    "existe_vinculacion": false,
    "vinculacion_influyo_precio": false
  },
  "precio_pago": {
    "tipo_pago": "Precio Pagado | Precio Por Pagar | No aplica (Consignación / Sin enajenación)",
    "forma_pago": "Transferencia Electrónica | Carta de Crédito | Compensación | Por Definir",
    "fecha_pago_o_vencimiento": "",
    "monto_factura": 0,
    "descripcion_mercancia_resumen": ""
  },
  "incrementables": {
    "flete_internacional": 0,
    "seguro": 0,
    "embalajes_envases": 0,
    "carga_descarga_manejo": 0,
    "comisiones_corretaje": 0,
    "regalias_licencias": 0,
    "otros_incrementables": 0,
    "detalle_otros": ""
  },
  "decrementables": {
    "flete_posterior_mexico": 0,
    "seguro_posterior_mexico": 0,
    "gastos_instalacion_armado": 0,
    "contribuciones_incluidas": 0,
    "otros_decrementables": 0
  },
  "alertas_validacion": [
    {
      "severidad": "Critico | Advertencia | OK",
      "titulo": "Título breve",
      "detalle": "Explicación concreta de qué revisar antes de transmitir en VUCEM.",
      "fundamento": "Ej. Art. 65 LA / Regla 1.5.1 RGCE"
    }
  ],
  "edocument_checklist": [
    {
      "documento": "Nombre del soporte documental para VUCEM (Regla 1.5.1 RGCE)",
      "obligatorio": true,
      "estado": "Adjunto | Pendiente | Si Aplica",
      "nota": "Qué debe contener el PDF digitalizado"
    }
  ]
}
`;

    const mve = await llamarGeminiJSON(contenidos, systemInstruction);

    // =========================================================================
    // CÁLCULO DETERMINÍSTICO EN SERVIDOR (0 TOKENS) + GUARDADO EN HISTORIAL
    // =========================================================================
    const resumen = calcularResumenMVE(mve, tcDof);
    if (mve?.datos_generales) {
      mve.datos_generales.tipo_cambio = resumen.tipo_cambio;
    }

    const dg = mve?.datos_generales || {};
    const payloadCompleto: any = {
      ...mve,
      carpeta: carpetaLimpia,
      resumen_calculo: {
        monto_factura: resumen.monto_factura,
        total_incrementables: resumen.total_incrementables,
        total_decrementables: resumen.total_decrementables,
        valor_aduana_moneda: resumen.valor_aduana_moneda,
        valor_aduana_mxn: resumen.valor_aduana_mxn,
      },
      archivos_analizados: {
        factura: archivoFactura.name,
        transporte: archivoTransporte?.name || null,
      },
    };

    const { data: insertado } = await supabase
      .from('historial_mve')
      .insert({
        user_id: user.id,
        carpeta: carpetaLimpia,
        numero_factura: String(dg.numero_factura || '').trim() || 'Sin factura',
        proveedor_razon_social: String(dg.proveedor_razon_social || '').trim() || null,
        importador_rfc: String(dg.importador_rfc || '').trim() || null,
        incoterm: String(dg.incoterm || '').trim() || null,
        moneda: String(dg.moneda || 'USD').trim() || 'USD',
        valor_aduana_mxn: resumen.valor_aduana_mxn,
        archivo_factura: archivoFactura.name,
        archivo_transporte: archivoTransporte?.name || null,
        datos_mve: payloadCompleto,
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
    console.error('Error en Asistente MVE:', error);
    const mensajeError =
      error?.status === 503 || error?.message?.includes('high demand')
        ? 'Alta demanda temporal en Google AI. Intenta nuevamente en unos segundos.'
        : `Detalle técnico: ${error?.message || JSON.stringify(error)}`;

    return NextResponse.json({ error: mensajeError }, { status: 500 });
  }
}