import 'bootstrap/dist/css/bootstrap.min.css'
import 'bootstrap-icons/font/bootstrap-icons.css'
import './style.css'
import { supabase } from './lib/supabase'

type PlayerPreview = { name: string; category: string }
type PublicAttendanceResult = {
  status: 'found' | 'not_found' | 'already_attended' | 'registered' | 'rate_limited'
  player?: PlayerPreview
  confirmationToken?: string
}

const app = document.querySelector<HTMLDivElement>('#public-attendance-app')!
let currentCarnet = ''
let confirmationToken = ''

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!)
}

function page(content: string) {
  app.innerHTML = `
    <main class="public-attendance-page">
      <section class="public-attendance-card">
        <div class="public-attendance-brand"><span><i class="bi bi-shield-fill"></i></span><div><strong>Academia de Fútbol</strong><small>Control de asistencia</small></div></div>
        <div class="public-attendance-content">${content}</div>
        <footer class="public-attendance-footer">Tus datos se usan únicamente para registrar la asistencia de hoy.</footer>
      </section>
    </main>`
}

function showSearch(message = '') {
  confirmationToken = ''
  page(`
    <div class="public-attendance-heading"><span class="public-kicker">Bienvenido al entrenamiento</span><h1>Registra tu asistencia</h1><p>Escribe tu número de carnet para buscar tu ficha.</p></div>
    ${message ? `<div class="alert alert-warning" role="status">${escapeHtml(message)}</div>` : ''}
    <form id="publicSearchForm">
      <label for="publicCarnet">Número de carnet</label>
      <div class="public-search-control"><i class="bi bi-person-vcard"></i><input id="publicCarnet" name="carnet" inputmode="text" autocomplete="off" minlength="4" maxlength="20" required placeholder="Ej. 12345678"><button type="submit" aria-label="Buscar carnet"><i class="bi bi-arrow-right"></i></button></div>
      <div id="publicSearchError" class="public-error" role="alert"></div>
    </form>
  `)
  document.querySelector('#publicSearchForm')?.addEventListener('submit', lookupPlayer)
}

async function lookupPlayer(event: Event) {
  event.preventDefault()
  const form = event.currentTarget as HTMLFormElement
  const submit = form.querySelector('button[type="submit"]') as HTMLButtonElement
  const input = form.elements.namedItem('carnet') as HTMLInputElement
  const error = document.querySelector('#publicSearchError')!
  currentCarnet = input.value.trim().toUpperCase()
  submit.disabled = true
  error.textContent = ''

  let data: PublicAttendanceResult | null
  let invokeError: Error | null
  try {
    const response = await supabase.functions.invoke<PublicAttendanceResult>('public-attendance', {
      body: { action: 'lookup', carnet: currentCarnet },
    })
    data = response.data
    invokeError = response.error
  } catch {
    submit.disabled = false
    error.textContent = 'No se pudo consultar la asistencia. Verifica tu conexión y vuelve a intentar.'
    return
  }
  submit.disabled = false
  if (invokeError || !data) {
    error.textContent = 'No se pudo consultar la asistencia. Verifica tu conexión y vuelve a intentar.'
    return
  }
  if (data.status === 'rate_limited') {
    error.textContent = 'Se alcanzó el límite de intentos. Espera unos minutos antes de volver a buscar.'
    return
  }
  if (data.status === 'not_found') {
    error.textContent = 'No se encontró un jugador activo con ese carnet. Verifica el número e inténtalo otra vez.'
    return
  }
  if (data.status === 'already_attended') {
    showAlreadyAttended(data.player)
    return
  }
  if (!data.player || !data.confirmationToken) {
    error.textContent = 'No se pudo completar la búsqueda. Inténtalo nuevamente.'
    return
  }
  confirmationToken = data.confirmationToken
  showConfirmation(data.player)
}

function showConfirmation(player: PlayerPreview) {
  page(`
    <div class="public-attendance-heading"><span class="public-kicker">Confirma tus datos</span><h1>¿Eres tú?</h1><p>Revisa la ficha antes de registrar la asistencia.</p></div>
    <div class="public-player-preview"><span class="public-player-avatar"><i class="bi bi-person-fill"></i></span><div><strong>${escapeHtml(player.name)}</strong><small>${escapeHtml(player.category)}</small></div></div>
    <div class="public-confirm-actions"><button class="public-back-button" id="searchAgain" type="button">No soy yo</button><button class="public-confirm-button" id="confirmAttendance" type="button"><i class="bi bi-check2"></i> Confirmar asistencia</button></div>
    <div class="public-error" id="publicConfirmError" role="alert"></div>
  `)
  document.querySelector('#searchAgain')?.addEventListener('click', () => showSearch())
  document.querySelector('#confirmAttendance')?.addEventListener('click', confirmAttendance)
}

function showAlreadyAttended(player?: PlayerPreview) {
  page(`
    <div class="public-result-icon already"><i class="bi bi-check2-circle"></i></div>
    <div class="public-attendance-heading result-heading"><span class="public-kicker">Asistencia de hoy</span><h1>Ya estás registrado</h1><p>${player ? escapeHtml(player.name) + ', tu asistencia ya figura para la jornada de hoy.' : 'La asistencia de hoy ya fue registrada.'}</p></div>
    <button class="public-confirm-button public-full-button" id="backToSearch" type="button">Volver</button>
  `)
  document.querySelector('#backToSearch')?.addEventListener('click', () => showSearch())
}

async function confirmAttendance(event: Event) {
  const button = event.currentTarget as HTMLButtonElement
  const error = document.querySelector('#publicConfirmError')!
  button.disabled = true
  let data: PublicAttendanceResult | null
  let invokeError: Error | null
  try {
    const response = await supabase.functions.invoke<PublicAttendanceResult>('public-attendance', {
      body: { action: 'confirm', carnet: currentCarnet, confirmationToken },
    })
    data = response.data
    invokeError = response.error
  } catch {
    button.disabled = false
    error.textContent = 'No se pudo registrar la asistencia. Vuelve a buscar tu carnet.'
    return
  }
  button.disabled = false

  if (invokeError || !data) {
    error.textContent = 'No se pudo registrar la asistencia. Vuelve a buscar tu carnet.'
    return
  }
  if (data.status === 'rate_limited') {
    error.textContent = 'Se alcanzó el límite de intentos. Espera unos minutos y vuelve a buscar tu carnet.'
    return
  }
  if (data.status === 'registered') {
    showSuccess()
    return
  }
  if (data.status === 'already_attended') {
    showAlreadyAttended()
    return
  }
  error.textContent = 'La confirmación venció. Vuelve a buscar tu carnet.'
}

function showSuccess() {
  page(`
    <div class="public-result-icon success"><i class="bi bi-check-lg"></i></div>
    <div class="public-attendance-heading result-heading"><span class="public-kicker">Asistencia registrada</span><h1>¡Listo!</h1><p>Tu asistencia de hoy quedó confirmada. Que tengas un gran entrenamiento.</p></div>
    <button class="public-confirm-button public-full-button" id="finishAttendance" type="button">Finalizar</button>
  `)
  document.querySelector('#finishAttendance')?.addEventListener('click', () => showSearch())
}

showSearch()
