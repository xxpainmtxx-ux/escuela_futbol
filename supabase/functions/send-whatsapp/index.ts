// Configuración segura: defina las variables privadas dentro de Supabase Edge Functions.
// WhatsApp_PROVIDER debe ser "meta" o "twilio".

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const provider = Deno.env.get('WHATSAPP_PROVIDER')
  if (!provider) {
    return new Response(JSON.stringify({ error: 'WhatsApp_PROVIDER no configurado' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const body = await request.json()
  if (!body.to || !body.message) {
    return new Response(JSON.stringify({ error: 'to y message son requeridos' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (provider === 'meta') {
    const token = Deno.env.get('META_WHATSAPP_TOKEN')
    const phoneId = Deno.env.get('META_WHATSAPP_PHONE_ID')
    if (!token || !phoneId) {
      return new Response(JSON.stringify({ error: 'Credenciales Meta incompletas' }), { status: 503, headers: corsHeaders })
    }
    // WhatsApp Cloud API acepta el mismo contrato de plantillas configuradas por Meta.
    const response = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(body.to).replace(/\D/g, ''),
        type: 'text',
        text: { preview_url: false, body: body.message },
      }),
    })
    const result = await response.json()
    return new Response(JSON.stringify(result), {
      status: response.ok ? 200 : response.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (provider === 'twilio') {
    const accountSid = Deno.env.get('TWILIO_ACCOUNT_SID')
    const authToken = Deno.env.get('TWILIO_AUTH_TOKEN')
    const from = Deno.env.get('TWILIO_WHATSAPP_FROM')
    if (!accountSid || !authToken || !from) {
      return new Response(JSON.stringify({ error: 'Credenciales Twilio incompletas' }), { status: 503, headers: corsHeaders })
    }
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        From: from,
        To: `whatsapp:+${String(body.to).replace(/\D/g, '')}`,
        Body: body.message,
      }),
    })
    const result = await response.text()
    return new Response(result, {
      status: response.ok ? 200 : response.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  return new Response(JSON.stringify({ error: 'Proveedor WhatsApp no reconocido' }), {
    status: 400,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
})
