import { createClient } from 'npm:@supabase/supabase-js@2'

type AttendanceActionResult = {
  status: 'found' | 'not_found' | 'already_attended' | 'registered' | 'rate_limited'
  player?: { name: string; category: string }
}

const allowedOrigin = Deno.env.get('PUBLIC_ATTENDANCE_ORIGIN') ?? 'http://localhost:5173'
const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'apikey, authorization, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}

function jsonResponse(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function base64UrlEncode(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlDecode(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4))
  return Uint8Array.from(binary, character => character.charCodeAt(0))
}

async function hmac(secret: string, value: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return new Uint8Array(signature)
}

async function createConfirmationToken(carnetHash: string, secret: string) {
  const payload = base64UrlEncode(new TextEncoder().encode(JSON.stringify({
    carnetHash,
    expiresAt: Date.now() + 5 * 60 * 1000,
  })))
  const signature = await hmac(secret, payload)
  return `${payload}.${base64UrlEncode(signature)}`
}

async function validateConfirmationToken(token: string, carnetHash: string, secret: string) {
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra) return false
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const validSignature = await crypto.subtle.verify(
    'HMAC',
    key,
    base64UrlDecode(signature),
    new TextEncoder().encode(payload),
  )
  if (!validSignature) return false

  const tokenData = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload)))
  return tokenData.carnetHash === carnetHash
    && typeof tokenData.expiresAt === 'number'
    && tokenData.expiresAt > Date.now()
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin')
  if (origin !== allowedOrigin) return jsonResponse({ error: 'Origen no permitido' }, 403)
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Método no permitido' }, 405)

  const hashSecret = Deno.env.get('ATTENDANCE_HASH_SECRET')
  const tokenSecret = Deno.env.get('ATTENDANCE_CONFIRM_SECRET')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!hashSecret || hashSecret.length < 32 || !tokenSecret || tokenSecret.length < 32
    || !supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'La asistencia pública no está configurada' }, 503)
  }

  let body: { action?: string; carnet?: string; confirmationToken?: string }
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'Solicitud inválida' }, 400)
  }

  const action = body.action
  const carnet = body.carnet?.trim().toUpperCase().replace(/\s+/g, '')
  if ((action !== 'lookup' && action !== 'confirm')
    || !carnet
    || carnet.length < 4
    || carnet.length > 20
    || !/^[A-Z0-9-]+$/.test(carnet)) {
    return jsonResponse({ error: 'Ingresa un número de carnet válido.' }, 400)
  }

  const forwardedIp = request.headers.get('cf-connecting-ip')
    ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    ?? 'unknown'
  const [ipHashBytes, carnetHashBytes] = await Promise.all([
    hmac(hashSecret, `ip:${forwardedIp}`),
    hmac(hashSecret, `carnet:${carnet}`),
  ])
  const toHex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  const ipHash = toHex(ipHashBytes)
  const carnetHash = toHex(carnetHashBytes)

  if (action === 'confirm') {
    if (!body.confirmationToken
      || !await validateConfirmationToken(body.confirmationToken, carnetHash, tokenSecret)) {
      return jsonResponse({ error: 'La confirmación venció. Busca el carnet nuevamente.' }, 400)
    }
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data, error } = await supabase.rpc('public_attendance_action', {
    p_carnet: carnet,
    p_action: action,
    p_ip_hash: ipHash,
    p_carnet_hash: carnetHash,
  })
  if (error) {
    console.error('Public attendance RPC failed', error.message)
    return jsonResponse({ error: 'No se pudo procesar la asistencia.' }, 500)
  }

  const result = data as AttendanceActionResult
  if (result.status === 'rate_limited') {
    return jsonResponse({ status: result.status }, 200)
  }
  if (action === 'lookup' && result.status === 'found') {
    return jsonResponse({
      status: result.status,
      player: result.player,
      confirmationToken: await createConfirmationToken(carnetHash, tokenSecret),
    }, 200)
  }
  if (result.status === 'not_found') {
    return jsonResponse({ status: result.status }, 200)
  }
  return jsonResponse({ status: result.status, player: result.player }, 200)
})
