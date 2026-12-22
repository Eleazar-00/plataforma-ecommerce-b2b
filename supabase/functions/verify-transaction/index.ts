// ============================================================================
// SUPABASE EDGE FUNCTION: verify-transaction (Endurecida con validación de empresa)
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const limpio = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, '')
    .replace(/-----END [A-Z ]+-----/g, '')
    .replace(/\s+/g, '');
  const binario = atob(limpio);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) {
    bytes[i] = binario.charCodeAt(i);
  }
  return bytes.buffer;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binario = atob(b64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) {
    bytes[i] = binario.charCodeAt(i);
  }
  return bytes.buffer;
}

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function stringifyCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== 'object') {
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) {
    return '[' + valor.map((v) => stringifyCanonico(v)).join(',') + ']';
  }
  const claves = Object.keys(valor as Record<string, unknown>).sort();
  return (
    '{' +
    claves
      .map((k) => JSON.stringify(k) + ':' + stringifyCanonico((valor as Record<string, unknown>)[k]))
      .join(',') +
    '}'
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Falta token de autorización.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const publicKeyPem = Deno.env.get('TRIMEXI_SIGNING_PUBLIC_KEY_PEM') ?? '';

    if (!supabaseUrl || !serviceRoleKey || !publicKeyPem) {
      return new Response(
        JSON.stringify({ error: 'Falta configurar TRIMEXI_SIGNING_PUBLIC_KEY_PEM en el servidor.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Sesión inválida.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const body = await req.json();
    const idFirma = body?.id_firma as string | undefined;
    if (!idFirma) {
      return new Response(JSON.stringify({ error: 'El campo id_firma es obligatorio.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const { data: firma, error: errFirma } = await supabaseAdmin
      .from('firma_transaccion')
      .select('*')
      .eq('id_firma', idFirma)
      .single();

    if (errFirma || !firma) {
      return new Response(JSON.stringify({ error: 'Evidencia de firma no encontrada.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Hallazgo 1C: Comprobar pertenencia del usuario al pedido (comprador, proveedor o admin)
    const { data: usuario } = await supabaseAdmin
      .from('usuario')
      .select('id_usuario, id_empresa, estado, usuario_rol(rol:id_rol(nombre_rol))')
      .eq('auth_user_id', userData.user.id)
      .maybeSingle();

    if (!usuario || usuario.estado !== 'activo') {
      return new Response(JSON.stringify({ error: 'Usuario no autorizado.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const esAdmin = (usuario.usuario_rol || []).some(
      (r: { rol?: { nombre_rol?: string } }) => r.rol?.nombre_rol === 'admin'
    );

    const { data: pedido } = await supabaseAdmin
      .from('pedido')
      .select('id_empresa_compradora, id_empresa_proveedora')
      .eq('id_pedido', firma.id_pedido)
      .single();

    const esParte =
      pedido &&
      (usuario.id_empresa === pedido.id_empresa_compradora ||
        usuario.id_empresa === pedido.id_empresa_proveedora);

    if (!esAdmin && !esParte) {
      return new Response(
        JSON.stringify({ error: 'No autorizado para verificar la firma de un pedido ajeno a su empresa.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: payloadActual, error: errPayload } = await supabaseAdmin.rpc(
      'fn_obtener_payload_canonico_pedido',
      { p_id_pedido: firma.id_pedido }
    );
    if (errPayload || !payloadActual) {
      throw new Error('No se pudo recalcular el contenido canónico del pedido.');
    }

    const textoFirmado = stringifyCanonico(firma.contenido_canonico);
    const textoActual = stringifyCanonico(payloadActual);
    const bytesFirmados = new TextEncoder().encode(textoFirmado);
    const bytesActuales = new TextEncoder().encode(textoActual);

    const hashActual = bytesToHex(await crypto.subtle.digest('SHA-256', bytesActuales));
    const hashCoincide = hashActual === firma.hash_sha256 && textoFirmado === textoActual;

    const clavePublica = await crypto.subtle.importKey(
      'spki',
      pemToArrayBuffer(publicKeyPem),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );

    const firmaValida = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      clavePublica,
      base64ToArrayBuffer(firma.firma_digital),
      bytesFirmados
    );

    const integridadOk = hashCoincide && firmaValida;

    await supabaseAdmin.from('firma_verificacion_log').insert({
      id_firma: firma.id_firma,
      id_usuario_verificador: usuario.id_usuario,
      hash_recalculado: hashActual,
      hash_coincide: hashCoincide,
      firma_valida: firmaValida,
      integridad_ok: integridadOk,
      detalle: integridadOk
        ? 'Integridad verificada: hash SHA-256 y firma ECDSA P-256 válidos sin alteraciones.'
        : 'Alerta de integridad: discrepancia en hash o firma digital.'
    });

    return new Response(
      JSON.stringify({
        ok: true,
        id_firma: firma.id_firma,
        id_pedido: firma.id_pedido,
        hash_almacenado: firma.hash_sha256,
        hash_recalculado: hashActual,
        hash_coincide: hashCoincide,
        firma_valida: firmaValida,
        integridad_ok: integridadOk,
        id_clave_publica: firma.id_clave_publica
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Error interno al verificar.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
