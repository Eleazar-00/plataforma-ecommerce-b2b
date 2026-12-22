// ============================================================================
// SUPABASE EDGE FUNCTION: sign-transaction
// ============================================================================
// Genera evidencia criptográfica (SHA-256 + ECDSA P-256) para pedidos y
// aceptaciones de cotizaciones en Trimexi.com (Sección 9 del análisis).
//
// SEGURIDAD:
// - La clave privada (`TRIMEXI_SIGNING_PRIVATE_KEY_PEM`) vive EXCLUSIVAMENTE
//   en los secretos del servidor (Supabase Secrets) y nunca llega al frontend.
// - Mecanismo interno de integridad académica/comercial (NO es e.firma ni CFDI SAT).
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

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binario = '';
  for (const byte of bytes) {
    binario += String.fromCharCode(byte);
  }
  return btoa(binario);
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
    const privateKeyPem = Deno.env.get('TRIMEXI_SIGNING_PRIVATE_KEY_PEM') ?? '';
    const keyId = Deno.env.get('TRIMEXI_SIGNING_KEY_ID') ?? 'trimexi-ecdsa-p256-v1';

    if (!supabaseUrl || !serviceRoleKey || !privateKeyPem) {
      return new Response(
        JSON.stringify({ error: 'Faltan secretos de firma en la configuración del servidor.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Sesión inválida o expirada.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const body = await req.json();
    const idPedido = body?.id_pedido as string | undefined;
    const tipoOperacion = (body?.tipo_operacion as string | undefined) ?? 'confirmacion_pedido_directo';

    if (!idPedido) {
      return new Response(JSON.stringify({ error: 'El campo id_pedido es obligatorio.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Obtener perfil del usuario autenticado
    const { data: usuario, error: errUsr } = await supabaseAdmin
      .from('usuario')
      .select('id_usuario, id_empresa, estado')
      .eq('auth_user_id', userData.user.id)
      .single();

    if (errUsr || !usuario || usuario.estado !== 'activo') {
      return new Response(JSON.stringify({ error: 'Usuario empresarial no activo o no encontrado.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Verificar pertenencia del usuario al pedido
    const { data: pedido, error: errPed } = await supabaseAdmin
      .from('pedido')
      .select('id_pedido, id_cotizacion, id_empresa_compradora, id_empresa_proveedora')
      .eq('id_pedido', idPedido)
      .single();

    if (errPed || !pedido) {
      return new Response(JSON.stringify({ error: 'Pedido no encontrado.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const esParte =
      usuario.id_empresa === pedido.id_empresa_compradora ||
      usuario.id_empresa === pedido.id_empresa_proveedora;

    if (!esParte) {
      return new Response(JSON.stringify({ error: 'No autorizado para firmar este pedido.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Recuperar payload canónico directamente desde PostgreSQL (sin confiar en el navegador)
    const { data: payloadCanonico, error: errPayload } = await supabaseAdmin.rpc(
      'fn_obtener_payload_canonico_pedido',
      { p_id_pedido: idPedido }
    );

    if (errPayload || !payloadCanonico) {
      throw new Error(errPayload?.message ?? 'No fue posible construir el payload canónico.');
    }

    const textoCanonico = stringifyCanonico(payloadCanonico);
    const datosBytes = new TextEncoder().encode(textoCanonico);

    // 1. Calcular hash SHA-256
    const hashBuffer = await crypto.subtle.digest('SHA-256', datosBytes);
    const hashSha256 = bytesToHex(hashBuffer);

    // 2. Firmar con ECDSA P-256 + SHA-256
    const clavePrivada = await crypto.subtle.importKey(
      'pkcs8',
      pemToArrayBuffer(privateKeyPem),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    );

    const firmaBuffer = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      clavePrivada,
      datosBytes
    );
    const firmaBase64 = bytesToBase64(firmaBuffer);

    // 3. Persistir evidencia inmutable en firma_transaccion
    const { data: firmaGuardada, error: errInsert } = await supabaseAdmin
      .from('firma_transaccion')
      .insert({
        id_pedido: pedido.id_pedido,
        id_cotizacion: pedido.id_cotizacion,
        id_usuario_firmante: usuario.id_usuario,
        id_empresa_firmante: usuario.id_empresa,
        tipo_operacion: tipoOperacion,
        contenido_canonico: payloadCanonico,
        hash_sha256: hashSha256,
        algoritmo: 'ECDSA-P256-SHA256',
        firma_digital: firmaBase64,
        id_clave_publica: keyId,
        estado_verificacion: 'valida',
        version_estructura: '1.0'
      })
      .select()
      .single();

    if (errInsert) {
      throw new Error(errInsert.message);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        firma: firmaGuardada,
        aviso: 'Evidencia criptográfica interna de integridad (no equivale a e.firma ni CFDI del SAT).'
      }),
      { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Error interno al firmar.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
