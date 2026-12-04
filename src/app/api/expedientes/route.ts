import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

const BUCKET_EXPEDIENTES = 'expedientes-docs';

const DOCUMENTOS_BASE_ART_59 = [
  'pedimento',
  'factura_cove',
  'transporte',
  'mve',
  'origen',
  'noms_rrnas',
  'comprobante_pago',
];

const MIME_PERMITIDOS = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/xml',
  'text/xml',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'application/csv',
]);

const MIME_POR_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.xml': 'application/xml',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv',
};

function resolverMimePermitido(archivo: File): string | null {
  const mimeRaw = (archivo.type || '').toLowerCase().trim();
  if (MIME_PERMITIDOS.has(mimeRaw)) {
    return mimeRaw === 'application/csv' ? 'text/csv' : mimeRaw;
  }

  const nombre = (archivo.name || '').toLowerCase().trim();
  const extMatch = nombre.match(/\.[a-z0-9]+$/);
  if (extMatch && MIME_POR_EXTENSION[extMatch[0]]) {
    return MIME_POR_EXTENSION[extMatch[0]];
  }

  return null;
}

async function obtenerUsuarioAutenticado(request: Request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

function sanitizarNombreArchivo(nombre: string) {
  return nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 100);
}

export async function GET(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action');

    // 1. Descarga / visualización privada mediante URL firmada (válida 5 minutos)
    if (action === 'download') {
      const docId = searchParams.get('docId');
      if (!docId) {
        return NextResponse.json({ error: 'Falta el ID del documento.' }, { status: 400 });
      }

      const { data: doc, error: docErr } = await supabase
        .from('expediente_documentos')
        .select('id, storage_path, nombre_archivo')
        .eq('id', docId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (docErr || !doc?.storage_path) {
        return NextResponse.json({ error: 'Documento no encontrado.' }, { status: 404 });
      }

      const { data: signed, error: signErr } = await supabase.storage
        .from(BUCKET_EXPEDIENTES)
        .createSignedUrl(doc.storage_path, 300);

      if (signErr || !signed?.signedUrl) {
        throw signErr || new Error('No se pudo generar el enlace seguro de descarga.');
      }

      return NextResponse.json({
        url: signed.signedUrl,
        nombre_archivo: doc.nombre_archivo,
      });
    }

    // 2. Carga completa de expedientes, sus documentos y cruce por carpeta
    const [
      { data: expedientes, error: expErr },
      { data: documentos, error: docsErr },
      { data: clasificaciones },
      { data: auditorias },
      { data: mves },
    ] = await Promise.all([
      supabase
        .from('expedientes_operacion')
        .select('*')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })
        .limit(50),
      supabase
        .from('expediente_documentos')
        .select('*')
        .eq('user_id', user.id),
      supabase
        .from('historial_clasificaciones')
        .select('id, carpeta, fraccion, nico, descripcion_usuario, arancel_igi, created_at')
        .eq('user_id', user.id)
        .not('carpeta', 'is', null)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('historial_auditorias')
        .select('id, carpeta, numero_pedimento, clave_pedimento, estatus_general, calificacion_cumplimiento, created_at')
        .eq('user_id', user.id)
        .not('carpeta', 'is', null)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('historial_mve')
        .select('id, carpeta, numero_factura, incoterm, moneda, valor_aduana_mxn, updated_at')
        .eq('user_id', user.id)
        .not('carpeta', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(100),
    ]);

    if (expErr) throw expErr;
    if (docsErr) throw docsErr;

    const docsPorExpediente = new Map<string, any[]>();
    for (const d of documentos || []) {
      const lista = docsPorExpediente.get(d.expediente_id) || [];
      lista.push(d);
      docsPorExpediente.set(d.expediente_id, lista);
    }

    const expedientesConDocs = (expedientes || []).map((exp) => ({
      ...exp,
      documentos: docsPorExpediente.get(exp.id) || [],
    }));

    // Carpetas existentes en los demás módulos para sugerencias y enlace
    const carpetasModulos = Array.from(
      new Set(
        [
          ...(clasificaciones || []).map((c) => c.carpeta),
          ...(auditorias || []).map((a) => a.carpeta),
          ...(mves || []).map((m) => m.carpeta),
        ]
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter((c) => c !== '')
      )
    ).sort((a, b) => a.localeCompare(b, 'es'));

    return NextResponse.json({
      expedientes: expedientesConDocs,
      vinculados: {
        clasificaciones: clasificaciones || [],
        auditorias: auditorias || [],
        mves: mves || [],
      },
      carpetas_sugeridas: carpetasModulos,
    });
  } catch (error: any) {
    console.error('Error GET /api/expedientes:', error);
    return NextResponse.json(
      { error: error.message || 'No se pudieron cargar los expedientes.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const contentType = request.headers.get('content-type') || '';

    // MODO A: Subir archivo a un documento del checklist (multipart/form-data)
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const expedienteId = String(formData.get('expediente_id') || '').trim();
      const tipoDocumento = String(formData.get('tipo_documento') || '').trim();
      const archivo = formData.get('archivo') as File | null;

      if (!expedienteId || !tipoDocumento || !archivo || archivo.size === 0) {
        return NextResponse.json(
          { error: 'Faltan datos o el archivo para cargar al expediente.' },
          { status: 400 }
        );
      }

      // Límite compatible con Vercel Serverless (4.5 MB máx.)
      if (archivo.size > 4.2 * 1024 * 1024) {
        return NextResponse.json(
          { error: 'El archivo excede 4.2 MB. Comprime el archivo antes de subirlo.' },
          { status: 413 }
        );
      }

      const mime = resolverMimePermitido(archivo);
      if (!mime) {
        return NextResponse.json(
          { error: 'Formato no permitido. Sube PDF, Excel (.xlsx/.xls/.csv), JPG, PNG, WebP o XML.' },
          { status: 400 }
        );
      }

      // Verificar que el expediente pertenezca al usuario
      const { data: exp } = await supabase
        .from('expedientes_operacion')
        .select('id')
        .eq('id', expedienteId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (!exp) {
        return NextResponse.json({ error: 'Expediente no encontrado.' }, { status: 404 });
      }

      // Si ya existía un archivo en esa ranura, borrarlo de Storage para ahorrar espacio
      const { data: docPrevio } = await supabase
        .from('expediente_documentos')
        .select('id, storage_path')
        .eq('expediente_id', expedienteId)
        .eq('tipo_documento', tipoDocumento)
        .eq('user_id', user.id)
        .maybeSingle();

      if (docPrevio?.storage_path) {
        await supabase.storage.from(BUCKET_EXPEDIENTES).remove([docPrevio.storage_path]);
      }

      const nombreLimpio = sanitizarNombreArchivo(archivo.name || 'documento.pdf');
      const storagePath = `${user.id}/${expedienteId}/${tipoDocumento}-${Date.now()}-${nombreLimpio}`;
      const buffer = Buffer.from(await archivo.arrayBuffer());

      const { error: uploadErr } = await supabase.storage
        .from(BUCKET_EXPEDIENTES)
        .upload(storagePath, buffer, {
          contentType: mime,
          upsert: true,
        });

      if (uploadErr) throw uploadErr;

      const ahora = new Date().toISOString();
      const { data: docActualizado, error: upsertErr } = await supabase
        .from('expediente_documentos')
        .upsert(
          {
            expediente_id: expedienteId,
            user_id: user.id,
            tipo_documento: tipoDocumento,
            estado: 'cargado',
            nombre_archivo: archivo.name,
            storage_path: storagePath,
            tamano_bytes: archivo.size,
            updated_at: ahora,
          },
          { onConflict: 'expediente_id,tipo_documento' }
        )
        .select('*')
        .single();

      if (upsertErr) throw upsertErr;

      await supabase
        .from('expedientes_operacion')
        .update({ updated_at: ahora })
        .eq('id', expedienteId)
        .eq('user_id', user.id);

      return NextResponse.json({ ok: true, documento: docActualizado });
    }

    // MODO B: Crear un nuevo expediente de operación (JSON)
    const body = await request.json();
    const nombreOperacion = String(body?.nombre_operacion || '').trim().slice(0, 120);
    const numeroPedimento = String(body?.numero_pedimento || '').trim().slice(0, 40) || null;
    const carpeta = String(body?.carpeta || '').trim().slice(0, 60) || null;
    const proveedor = String(body?.proveedor || '').trim().slice(0, 100) || null;
    const tipoOperacion = body?.tipo_operacion === 'Exportación' ? 'Exportación' : 'Importación';
    const notas = String(body?.notas || '').trim().slice(0, 500) || null;

    if (!nombreOperacion) {
      return NextResponse.json(
        { error: 'Por favor ingresa un nombre o referencia para el expediente.' },
        { status: 400 }
      );
    }

    const { data: nuevoExp, error: insertExpErr } = await supabase
      .from('expedientes_operacion')
      .insert({
        user_id: user.id,
        nombre_operacion: nombreOperacion,
        numero_pedimento: numeroPedimento,
        carpeta,
        proveedor,
        tipo_operacion: tipoOperacion,
        notas,
      })
      .select('*')
      .single();

    if (insertExpErr || !nuevoExp) throw insertExpErr || new Error('No se pudo crear el expediente.');

    const filasDocs = DOCUMENTOS_BASE_ART_59.map((tipo) => ({
      expediente_id: nuevoExp.id,
      user_id: user.id,
      tipo_documento: tipo,
      estado: 'pendiente',
    }));

    const { data: docsCreados, error: docsErr } = await supabase
      .from('expediente_documentos')
      .insert(filasDocs)
      .select('*');

    if (docsErr) throw docsErr;

    return NextResponse.json({
      ok: true,
      expediente: {
        ...nuevoExp,
        documentos: docsCreados || [],
      },
    });
  } catch (error: any) {
    console.error('Error POST /api/expedientes:', error);
    return NextResponse.json(
      { error: error.message || 'No se pudo procesar la solicitud del expediente.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await obtenerUsuarioAutenticado(request);
    if (!user) {
      return NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 });
    }

    const body = await request.json();
    const ahora = new Date().toISOString();

    // Cambiar estado de un documento (ej. marcar "no_aplica" o regresar a "pendiente")
    if (body?.tipo === 'documento') {
      const expedienteId = String(body?.expediente_id || '').trim();
      const tipoDocumento = String(body?.tipo_documento || '').trim();
      const nuevoEstado = body?.estado === 'no_aplica' ? 'no_aplica' : 'pendiente';
      const notas = typeof body?.notas === 'string' ? body.notas.trim().slice(0, 300) : undefined;

      if (!expedienteId || !tipoDocumento) {
        return NextResponse.json({ error: 'Faltan datos del documento.' }, { status: 400 });
      }

      // Si se cambia a no_aplica o pendiente y había archivo, limpiar Storage
      const { data: docPrevio } = await supabase
        .from('expediente_documentos')
        .select('storage_path')
        .eq('expediente_id', expedienteId)
        .eq('tipo_documento', tipoDocumento)
        .eq('user_id', user.id)
        .maybeSingle();

      if (docPrevio?.storage_path) {
        await supabase.storage.from(BUCKET_EXPEDIENTES).remove([docPrevio.storage_path]);
      }

      const payload: any = {
        expediente_id: expedienteId,
        user_id: user.id,
        tipo_documento: tipoDocumento,
        estado: nuevoEstado,
        nombre_archivo: null,
        storage_path: null,
        tamano_bytes: null,
        updated_at: ahora,
      };
      if (notas !== undefined) payload.notas = notas || null;

      const { data: actualizado, error } = await supabase
        .from('expediente_documentos')
        .upsert(payload, { onConflict: 'expediente_id,tipo_documento' })
        .select('*')
        .single();

      if (error) throw error;

      await supabase
        .from('expedientes_operacion')
        .update({ updated_at: ahora })
        .eq('id', expedienteId)
        .eq('user_id', user.id);

      return NextResponse.json({ ok: true, documento: actualizado });
    }

    // Actualizar datos del expediente (carpeta, pedimento, notas)
    const expedienteId = String(body?.id || '').trim();
    if (!expedienteId) {
      return NextResponse.json({ error: 'Falta el ID del expediente.' }, { status: 400 });
    }

    const cambios: any = { updated_at: ahora };
    if (typeof body?.carpeta === 'string') cambios.carpeta = body.carpeta.trim().slice(0, 60) || null;
    if (typeof body?.numero_pedimento === 'string') {
      cambios.numero_pedimento = body.numero_pedimento.trim().slice(0, 40) || null;
    }
    if (typeof body?.notas === 'string') cambios.notas = body.notas.trim().slice(0, 500) || null;

    const { data, error } = await supabase
      .from('expedientes_operacion')
      .update(cambios)
      .eq('id', expedienteId)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (error) throw error;
    return NextResponse.json({ ok: true, expediente: data });
  } catch (error: any) {
    console.error('Error PATCH /api/expedientes:', error);
    return NextResponse.json(
      { error: error.message || 'No se pudo actualizar el expediente.' },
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
    const docId = searchParams.get('docId');
    const expedienteId = searchParams.get('expedienteId');

    // Eliminar solo el archivo de un documento del checklist
    if (docId) {
      const { data: doc } = await supabase
        .from('expediente_documentos')
        .select('id, expediente_id, storage_path')
        .eq('id', docId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (!doc) {
        return NextResponse.json({ error: 'Documento no encontrado.' }, { status: 404 });
      }

      if (doc.storage_path) {
        await supabase.storage.from(BUCKET_EXPEDIENTES).remove([doc.storage_path]);
      }

      const { data: docLimpio, error } = await supabase
        .from('expediente_documentos')
        .update({
          estado: 'pendiente',
          nombre_archivo: null,
          storage_path: null,
          tamano_bytes: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', docId)
        .eq('user_id', user.id)
        .select('*')
        .single();

      if (error) throw error;
      return NextResponse.json({ ok: true, documento: docLimpio });
    }

    // Eliminar un expediente completo (limpiando primero sus archivos en Storage)
    if (expedienteId) {
      const { data: docs } = await supabase
        .from('expediente_documentos')
        .select('storage_path')
        .eq('expediente_id', expedienteId)
        .eq('user_id', user.id);

      const rutas = (docs || [])
        .map((d) => d.storage_path)
        .filter((p): p is string => Boolean(p));

      if (rutas.length > 0) {
        await supabase.storage.from(BUCKET_EXPEDIENTES).remove(rutas);
      }

      const { error } = await supabase
        .from('expedientes_operacion')
        .delete()
        .eq('id', expedienteId)
        .eq('user_id', user.id);

      if (error) throw error;
      return NextResponse.json({ ok: true, id: expedienteId });
    }

    return NextResponse.json({ error: 'Especifica docId o expedienteId.' }, { status: 400 });
  } catch (error: any) {
    console.error('Error DELETE /api/expedientes:', error);
    return NextResponse.json(
      { error: error.message || 'No se pudo eliminar.' },
      { status: 500 }
    );
  }
}