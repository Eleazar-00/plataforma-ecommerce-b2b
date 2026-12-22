// ============================================================================
// SUPABASE EDGE FUNCTION: authorize-purchase-otp
// ============================================================================
// Código de autorización comercial de un solo uso (alineado a NIST 800-63B):
// - Código aleatorio de 6 dígitos
// - Vigencia máxima de 10 minutos
// - Una sola utilización (se invalida al verificarse)
// - Máximo 5 intentos fallidos antes de bloqueo
// - Cooldown de 60 segundos entre reenvíos
// - Almacena únicamente SHA-256(codigo + salt + id_pedido + monto), nunca el código en claro
// - Vinculado al pedido exacto y al importe congelado en PostgreSQL
// - Este código autoriza la operación comercial en Trimexi; NO sustituye la
//   e.firma del SAT ni la autenticación bancaria 3D Secure 2.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function jsonResp(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
}

async function sha256Hex(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generarCodigo6Digitos(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(arr[0] % 1000000).padStart(6, '0');
}

function generarSaltHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function enmascararDestino(valor: string, canal: string): string {
  if (canal === 'telefono') {
    const dig = valor.replace(/\D/g, '');
    return dig.length >= 4 ? `••••••${dig.slice(-4)}` : '••••';
  }
  const [user, dom] = valor.split('@');
  if (!dom) return '••••';
  return `${user.slice(0, 2)}•••@${dom}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResp({ error: 'Método no permitido.' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return jsonResp({ error: 'Falta token de autorización.' }, 401);

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const otpPepper = Deno.env.get('OTP_PEPPER') ?? 'trimexi-otp-academic-pepper-v1';
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !userData?.user) return jsonResp({ error: 'Sesión inválida o expirada.' }, 401);

    const body = await req.json();
    const accion = String(body?.accion ?? '').trim(); // 'solicitar' | 'verificar'
    const idPedido = String(body?.id_pedido ?? '').trim();
    const canal = ['correo', 'telefono'].includes(body?.canal) ? body.canal : 'correo';

    if (!idPedido) return jsonResp({ error: 'id_pedido es obligatorio.' }, 400);

    const { data: usuario } = await supabaseAdmin
      .from('usuario')
      .select('id_usuario, id_empresa, nombre, correo, telefono, estado')
      .eq('auth_user_id', userData.user.id)
      .single();

    if (!usuario || usuario.estado !== 'activo') {
      return jsonResp({ error: 'Usuario empresarial inactivo o no autorizado.' }, 403);
    }

    const { data: pedido } = await supabaseAdmin
      .from('pedido')
      .select('id_pedido, folio, id_empresa_compradora, total, estado')
      .eq('id_pedido', idPedido)
      .single();

    if (!pedido) return jsonResp({ error: 'Pedido no encontrado.' }, 404);
    if (pedido.id_empresa_compradora !== usuario.id_empresa) {
      return jsonResp({ error: 'No autorizado para autorizar pedidos de otra empresa.' }, 403);
    }
    if (pedido.estado !== 'pendiente_pago') {
      return jsonResp({ error: `El pedido ${pedido.folio} no está pendiente de pago.` }, 409);
    }

    const montoExacto = Number(pedido.total).toFixed(2);

    if (accion === 'solicitar') {
      const { data: ultimo } = await supabaseAdmin
        .from('autorizacion_compra_otp')
        .select('id_autorizacion, ultimo_reenvio_en, usado')
        .eq('id_pedido', pedido.id_pedido)
        .eq('id_usuario', usuario.id_usuario)
        .eq('usado', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (ultimo) {
        const segTranscurridos = (Date.now() - new Date(ultimo.ultimo_reenvio_en).getTime()) / 1000;
        if (segTranscurridos < 60) {
          const espera = Math.ceil(60 - segTranscurridos);
          return jsonResp({ error: `Espera ${espera} segundos antes de solicitar un nuevo código.`, cooldown_segundos: espera }, 429);
        }
        await supabaseAdmin.from('autorizacion_compra_otp').update({ usado: true }).eq('id_autorizacion', ultimo.id_autorizacion);
      }

      const codigo = generarCodigo6Digitos();
      const salt = generarSaltHex();
      const hash = await sha256Hex(`${codigo}:${salt}:${pedido.id_pedido}:${montoExacto}:${otpPepper}`);
      const destinoReal = canal === 'telefono' ? (usuario.telefono || usuario.correo) : usuario.correo;
      const destinoMask = enmascararDestino(destinoReal, canal);
      const expiraEn = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      const { data: creado, error: errIns } = await supabaseAdmin
        .from('autorizacion_compra_otp')
        .insert({
          id_pedido: pedido.id_pedido,
          id_usuario: usuario.id_usuario,
          id_empresa: usuario.id_empresa,
          monto_autorizado: Number(montoExacto),
          canal_envio: canal,
          destino_enmascarado: destinoMask,
          codigo_hash_sha256: hash,
          salt_hex: salt,
          intentos: 0,
          max_intentos: 5,
          usado: false,
          expira_en: expiraEn
        })
        .select('id_autorizacion, expira_en, destino_enmascarado, max_intentos')
        .single();

      if (errIns) throw new Error(errIns.message);

      // Registrar notificación interna con el código en entorno académico si no hay proveedor SMTP externo
      const esSandbox = (Deno.env.get('MP_ENVIRONMENT') ?? 'sandbox') !== 'produccion';
      await supabaseAdmin.from('notificacion').insert({
        id_usuario: usuario.id_usuario,
        tipo_evento: 'codigo_autorizacion_compra',
        titulo: `Código de autorización para pedido ${pedido.folio}`,
        contenido: `Tu código de un solo uso para autorizar $${montoExacto} MXN es: ${codigo}. Vigencia: 10 minutos.`,
        es_critica: true,
        referencia_tipo: 'pedido',
        referencia_id: pedido.id_pedido
      });

      return jsonResp({
        ok: true,
        id_autorizacion: creado.id_autorizacion,
        expira_en: creado.expira_en,
        destino_enmascarado: creado.destino_enmascarado,
        cooldown_segundos: 60,
        // Solo se expone en sandbox académico para pruebas sin SMTP/SMS externo
        codigo_sandbox: esSandbox ? codigo : undefined
      });
    }

    if (accion === 'verificar') {
      const codigoIngresado = String(body?.codigo ?? '').trim();
      if (!/^\d{6}$/.test(codigoIngresado)) {
        return jsonResp({ error: 'El código de autorización debe tener exactamente 6 dígitos numéricos.' }, 400);
      }

      const { data: otp } = await supabaseAdmin
        .from('autorizacion_compra_otp')
        .select('*')
        .eq('id_pedido', pedido.id_pedido)
        .eq('id_usuario', usuario.id_usuario)
        .eq('usado', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!otp) {
        return jsonResp({ error: 'No existe un código activo para este pedido. Solicita uno nuevo.' }, 404);
      }

      if (new Date(otp.expira_en).getTime() < Date.now()) {
        await supabaseAdmin.from('autorizacion_compra_otp').update({ usado: true }).eq('id_autorizacion', otp.id_autorizacion);
        return jsonResp({ error: 'El código expiró (vigencia máxima de 10 minutos). Solicita uno nuevo.' }, 410);
      }

      if (otp.intentos >= otp.max_intentos) {
        await supabaseAdmin.from('autorizacion_compra_otp').update({ usado: true }).eq('id_autorizacion', otp.id_autorizacion);
        return jsonResp({ error: 'Se alcanzó el límite máximo de 5 intentos fallidos. Solicita un nuevo código.' }, 429);
      }

      if (Number(otp.monto_autorizado).toFixed(2) !== montoExacto) {
        return jsonResp({ error: 'El importe del pedido cambió; solicita un nuevo código de autorización.' }, 409);
      }

      const hashCalculado = await sha256Hex(`${codigoIngresado}:${otp.salt_hex}:${pedido.id_pedido}:${montoExacto}:${otpPepper}`);
      if (hashCalculado !== otp.codigo_hash_sha256) {
        const nuevosIntentos = otp.intentos + 1;
        const bloqueado = nuevosIntentos >= otp.max_intentos;
        await supabaseAdmin
          .from('autorizacion_compra_otp')
          .update({ intentos: nuevosIntentos, usado: bloqueado })
          .eq('id_autorizacion', otp.id_autorizacion);
        const restantes = Math.max(0, otp.max_intentos - nuevosIntentos);
        return jsonResp(
          {
            error: bloqueado
              ? 'Código incorrecto. Se agotaron los 5 intentos; solicita un nuevo código.'
              : `Código incorrecto. Te quedan ${restantes} intento(s).`,
            intentos_restantes: restantes
          },
          401
        );
      }

      await supabaseAdmin
        .from('autorizacion_compra_otp')
        .update({ usado: true, autorizado_en: new Date().toISOString() })
        .eq('id_autorizacion', otp.id_autorizacion);

      return jsonResp({
        ok: true,
        autorizado: true,
        id_autorizacion: otp.id_autorizacion,
        folio: pedido.folio,
        monto_autorizado: Number(montoExacto),
        autorizado_en: new Date().toISOString()
      });
    }

    return jsonResp({ error: 'Acción inválida. Usa solicitar o verificar.' }, 400);
  } catch (error) {
    return jsonResp({ error: error instanceof Error ? error.message : 'Error interno en autorización OTP.' }, 500);
  }
});
