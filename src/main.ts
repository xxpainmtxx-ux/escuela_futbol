import 'bootstrap/dist/css/bootstrap.min.css'
import 'bootstrap-icons/font/bootstrap-icons.css'
import './style.css'
import QRCode from 'qrcode'
import { supabase, supabaseProjectUrl } from './lib/supabase'
import { createAttendance, createMember, createPayment, loadAcademyData, loadMemberHistory } from './services/academy'
import type { AcademyData, Attendance, Member } from './services/academy'

type Reminder = { id: string; memberId: string; type: '3 días antes' | 'Vence hoy'; date: string; status: 'Pendiente' | 'Enviado' }

const app = document.querySelector<HTMLDivElement>('#app')!
let categories = ['Sub-6', 'Sub-8', 'Sub-10', 'Sub-12', 'Sub-14', 'Sub-16', 'Sub-18']
let view = 'dashboard'
let signedInName = ''
let signedInRole = ''
let sidebarCollapsed = false
let mobileMenuOpen = false
function uid() { return crypto.randomUUID() }

function today() {
  const date = new Date()
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00`)
  value.setDate(value.getDate() + days)
  return value.toISOString().slice(0, 10)
}
function formatDate(date: string) {
  if (!date) return '-'
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year}`
}
function money(amount: number) {
  return new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(amount)
}
function escapeHtml(value: unknown) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!)
}
let data: AcademyData = { members: [], attendance: [], payments: [], monthlyFees: [], categories }
function memberName(member: Member) { return `${member.name} ${member.surname}` }
function memberById(id: string) { return data.members.find(member => member.id === id) }
function balance(member: Member) {
  return data.monthlyFees
    .filter(fee => fee.memberId === member.id)
    .reduce((sum, fee) => sum + Math.max(0, fee.amount - fee.paidAmount), 0)
}

async function refreshData() {
  data = await loadAcademyData()
  categories = data.categories
}

async function initializeApp() {
  const { data: userResult, error: userError } = await supabase.auth.getUser()
  if (userError) throw userError
  if (!userResult.user) {
    renderLogin()
    return
  }

  const profileResult = await supabase.from('profiles')
    .select('full_name,role,is_active')
    .eq('id', userResult.user.id)
    .single()
  if (profileResult.error) throw profileResult.error
  if (!profileResult.data.is_active) {
    await supabase.auth.signOut()
    renderLogin('La cuenta está desactivada. Contacta al administrador.')
    return
  }

  signedInName = profileResult.data.full_name
  signedInRole = profileResult.data.role
  await refreshData()
  render()
}

function renderLogin(errorMessage = '') {
  app.innerHTML = `<main class="login-page"><section class="login-card">
    <div class="brand-mark login-mark"><i class="bi bi-shield-fill"></i></div>
    <p class="login-eyebrow">Panel administrativo</p><h1>Academia de Fútbol</h1>
    <p class="login-subtitle">Inicia sesión con una cuenta creada en Supabase.</p>
    ${errorMessage ? `<div class="alert alert-danger">${escapeHtml(errorMessage)}</div>` : ''}
    <form id="loginForm"><label>Correo electrónico</label><input class="form-control mb-3" type="email" name="email" autocomplete="username" required>
      <label>Contraseña</label><input class="form-control" type="password" name="password" autocomplete="current-password" required>
      <div class="login-error" id="loginError"></div><button class="btn btn-primary w-100 mt-3" type="submit">Iniciar sesión</button>
    </form>
  </section></main>`
  document.querySelector('#loginForm')?.addEventListener('submit', async event => {
    event.preventDefault()
    const form = event.target as HTMLFormElement
    const values = new FormData(form)
    const errorBox = document.querySelector('#loginError')!
    const button = form.querySelector('button[type="submit"]') as HTMLButtonElement
    button.disabled = true
    button.textContent = 'Ingresando...'
    const { error } = await supabase.auth.signInWithPassword({
      email: String(values.get('email')).trim(),
      password: String(values.get('password')),
    })
    if (error) {
      errorBox.textContent = error.message
      button.disabled = false
      button.textContent = 'Iniciar sesión'
      return
    }
    try {
      await initializeApp()
    } catch (initializationError) {
      errorBox.textContent = initializationError instanceof Error ? initializationError.message : 'No se pudo cargar la cuenta.'
      button.disabled = false
      button.textContent = 'Iniciar sesión'
    }
  })
}

function shell(content: string) {
  app.innerHTML = `
    <aside class="sidebar ${sidebarCollapsed ? 'collapsed' : ''} ${mobileMenuOpen ? 'open' : ''}" id="sidebar">
      <div class="brand"><div class="brand-mark"><i class="bi bi-shield-fill"></i></div><div class="brand-copy"><strong>Academia</strong><span>Fútbol Bolivia</span></div></div>
      <nav class="nav flex-column">
        ${navItem('dashboard', 'bi-grid-1x2-fill', 'Inicio')}
        ${navItem('members', 'bi-person-badge-fill', 'Inscritos')}
        ${navItem('attendance', 'bi-calendar-check-fill', 'Asistencia')}
        ${navItem('attendance-qr', 'bi-qr-code-scan', 'QR de asistencia')}
        ${navItem('payments', 'bi-cash-stack', 'Mensualidades')}
        ${navItem('reminders', 'bi-whatsapp', 'Recordatorios')}
        ${navItem('reports', 'bi-bar-chart-fill', 'Reportes')}
        ${navItem('settings', 'bi-gear-fill', 'Configuración')}
      </nav>
      <div class="sidebar-footer"><div class="avatar">${escapeHtml(signedInName.slice(0, 2).toUpperCase())}</div><div><strong>${escapeHtml(signedInName)}</strong><span>${signedInRole === 'admin' ? 'Administrador' : 'Secretario'}</span></div></div>
    </aside>
    <button class="sidebar-scrim ${mobileMenuOpen ? 'visible' : ''}" id="sidebarScrim" type="button" aria-label="Cerrar menú"></button>
    <main class="main-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}">
      <header class="topbar">
        <button class="icon-button sidebar-toggle" id="menuButton" type="button" aria-label="Alternar menú" aria-expanded="${window.matchMedia('(max-width: 991px)').matches ? mobileMenuOpen : !sidebarCollapsed}"><i class="bi bi-list"></i></button>
        <div class="school-title">Academia de Fútbol</div>
        <div class="topbar-user"><span>${escapeHtml(signedInName)}</span><button class="icon-button" id="signOutButton" type="button" aria-label="Cerrar sesión"><i class="bi bi-box-arrow-right"></i></button></div>
      </header>
      <section class="content">${content}</section>
    </main>`
  document.querySelector('#menuButton')?.addEventListener('click', () => {
    if (window.matchMedia('(max-width: 991px)').matches) mobileMenuOpen = !mobileMenuOpen
    else sidebarCollapsed = !sidebarCollapsed
    render()
  })
  document.querySelector('#sidebarScrim')?.addEventListener('click', () => {
    mobileMenuOpen = false
    render()
  })
  document.querySelector('#signOutButton')?.addEventListener('click', async () => {
    const { error } = await supabase.auth.signOut()
    if (error) alert(`No se pudo cerrar sesión: ${error.message}`)
    else renderLogin()
  })
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    view = (button as HTMLElement).dataset.view!
    mobileMenuOpen = false
    render()
  }))
}
function navItem(target: string, icon: string, label: string) {
  return `<button class="nav-link ${view === target ? 'active' : ''}" data-view="${target}" type="button" aria-label="${label}" title="${label}"><i class="bi ${icon}"></i><span>${label}</span></button>`
}
function stat(icon: string, value: string | number, label: string, tone: string) {
  return `<div class="col-sm-6 col-xl-3"><div class="stat-card ${tone}"><div class="stat-icon"><i class="bi ${icon}"></i></div><div><strong>${value}</strong><span>${label}</span></div></div></div>`
}
function render() {
  if (view === 'members') renderMembers()
  else if (view === 'attendance') renderAttendance()
  else if (view === 'attendance-qr') renderAttendanceQr()
  else if (view === 'payments') renderPayments()
  else if (view === 'reminders') renderReminders()
  else if (view === 'reports') renderReports()
  else if (view === 'settings') renderSettings()
  else renderDashboard()
}

function renderDashboard() {
  const active = data.members.filter(member => member.status === 'Activo').length
  shell(`
    <div class="dashboard-welcome">
      <div class="welcome-copy">
        <span class="welcome-kicker"><i class="bi bi-circle-fill"></i> Panel de gestión</span>
        <h1>Bienvenido a la cancha.</h1>
        <p>Gestiona lo importante de tu academia en pocos pasos.</p>
      </div>
      <div class="welcome-ball" aria-hidden="true"><i class="bi bi-dribbble"></i></div>
      <div class="welcome-lines" aria-hidden="true"></div>
    </div>
    <section class="home-workspace" aria-label="Resumen y accesos directos">
      <article class="active-players-card">
        <div class="active-card-top"><span>Plantel activo</span><i class="bi bi-people-fill"></i></div>
        <div class="active-card-count"><strong>${active}</strong><span>jugadores</span></div>
        <div class="active-card-bottom"><span class="active-indicator"></span> Inscritos actualmente</div>
        <i class="bi bi-shield-shaded active-watermark" aria-hidden="true"></i>
      </article>
      <div class="home-actions">
        <div class="home-actions-heading"><div><span>Accesos rápidos</span><p>¿Qué necesitas hacer?</p></div><i class="bi bi-arrow-down-right"></i></div>
        <div class="home-action-grid">
          <button class="home-action-card action-register" id="quickMember" type="button">
            <span class="home-action-icon"><i class="bi bi-person-plus-fill"></i></span>
            <span class="home-action-copy"><strong>Inscribir miembro</strong><small>Agregar un nuevo jugador</small></span>
            <i class="bi bi-arrow-up-right action-arrow"></i>
          </button>
          <button class="home-action-card action-attendance" id="quickAttendance" type="button">
            <span class="home-action-icon"><i class="bi bi-calendar2-check-fill"></i></span>
            <span class="home-action-copy"><strong>Registrar asistencia</strong><small>Buscar por número de carnet</small></span>
            <i class="bi bi-arrow-up-right action-arrow"></i>
          </button>
          <button class="home-action-card action-payment" id="quickPayment" type="button">
            <span class="home-action-icon"><i class="bi bi-cash-coin"></i></span>
            <span class="home-action-copy"><strong>Registrar pago</strong><small>Guardar una mensualidad</small></span>
            <i class="bi bi-arrow-up-right action-arrow"></i>
          </button>
        </div>
      </div>
    </section>`)
  document.querySelector('#quickMember')?.addEventListener('click', openMemberModal)
  document.querySelector('#quickAttendance')?.addEventListener('click', openAttendanceModal)
  document.querySelector('#quickPayment')?.addEventListener('click', openPaymentModal)
}
function renderMembers() {
  shell(`
    <div class="page-heading"><div><p>Administración</p><h1>Inscritos</h1></div><button class="btn btn-primary" id="newMember"><i class="bi bi-plus-lg"></i> Nuevo miembro</button></div>
    <div class="panel"><div class="filter-bar"><div class="search-box"><i class="bi bi-search"></i><input id="memberSearch" placeholder="Buscar por nombre o carnet"></div><select class="form-select" id="categoryFilter"><option value="">Todas las categorías</option>${categories.map(category => `<option>${escapeHtml(category)}</option>`).join('')}</select></div><div id="membersTable">${membersTable(data.members)}</div></div>`)
  document.querySelector('#newMember')?.addEventListener('click', openMemberModal)
  document.querySelector('#memberSearch')?.addEventListener('input', filterMembers)
  document.querySelector('#categoryFilter')?.addEventListener('change', filterMembers)
  bindHistoryButtons()
}
function membersTable(list: Member[]) {
  if (!list.length) return '<div class="empty-state"><i class="bi bi-person-plus"></i><p>Aún no hay miembros inscritos.</p></div>'
  return `<div class="table-responsive"><table class="table app-table"><thead><tr><th>Jugador</th><th>Carnet</th><th>Teléfono</th><th>Categoría</th><th>Mensualidad</th><th>Estado</th><th></th></tr></thead><tbody>${list.map(member => `<tr><td><strong>${escapeHtml(memberName(member))}</strong><small>${formatDate(member.enrolledAt)}</small></td><td><span class="carnet">${escapeHtml(member.carnet)}</span></td><td>${escapeHtml(member.phone)}</td><td>${escapeHtml(member.category)}</td><td><strong>${money(member.monthlyFee)}</strong><small>Saldo ${money(balance(member))}</small></td><td><span class="status ${member.status === 'Activo' ? 'success' : 'secondary'}">${member.status}</span></td><td><button class="btn btn-sm btn-outline-secondary history-button" type="button" data-history="${escapeHtml(member.id)}"><i class="bi bi-journal-text"></i><span>Ficha</span></button></td></tr>`).join('')}</tbody></table></div>`
}
function bindHistoryButtons() {
  document.querySelectorAll<HTMLButtonElement>('[data-history]').forEach(button => {
    button.addEventListener('click', () => showMemberHistory(button.dataset.history!))
  })
}
function filterMembers() {
  const search = (document.querySelector('#memberSearch') as HTMLInputElement).value.toLowerCase()
  const category = (document.querySelector('#categoryFilter') as HTMLSelectElement).value
  document.querySelector('#membersTable')!.innerHTML = membersTable(data.members.filter(member =>
    (!search || memberName(member).toLowerCase().includes(search) || member.carnet.toLowerCase().includes(search)) &&
    (!category || member.category === category)))
  bindHistoryButtons()
}
function showMemberHistory(memberId: string) {
  const member = memberById(memberId)
  if (!member) return
  modal(`<div class="modal-header-custom"><div><p>Registro individual</p><h2>Ficha del jugador</h2></div><button type="button" data-close aria-label="Cerrar"><i class="bi bi-x-lg"></i></button></div>
    <div class="player-history-profile"><span class="history-profile-avatar"><i class="bi bi-person-fill"></i></span><div><strong>${escapeHtml(memberName(member))}</strong><small>${escapeHtml(member.category)} · Carnet ${escapeHtml(member.carnet)}</small></div><span class="status ${member.status === 'Activo' ? 'success' : 'secondary'}">${member.status}</span></div>
    <div id="memberHistoryContent"><div class="history-loading"><span class="spinner-border spinner-border-sm"></span> Cargando historial…</div></div>`)
  void loadMemberHistory(member.id).then(history => {
    const container = document.querySelector('#memberHistoryContent')
    if (!container) return
    const feesHtml = history.monthlyFees.length
      ? history.monthlyFees.map(fee => `<div class="history-entry"><span class="history-entry-icon fee"><i class="bi bi-calendar2-week"></i></span><div class="history-entry-main"><strong>Mensualidad · vence ${formatDate(fee.dueDate)}</strong><small>Pagado ${money(fee.paidAmount)} de ${money(fee.amount)}</small></div><span class="history-entry-amount">${money(Math.max(0, fee.amount - fee.paidAmount))}</span></div>`).join('')
      : '<div class="history-empty">Aún no hay periodos de mensualidad.</div>'
    const paymentsHtml = history.payments.length
      ? history.payments.map(payment => `<div class="history-entry"><span class="history-entry-icon payment"><i class="bi bi-cash"></i></span><div class="history-entry-main"><strong>${formatDate(payment.date)}</strong><small>${escapeHtml(payment.method)}</small></div><span class="history-entry-amount">${money(payment.amount)}</span></div>`).join('')
      : '<div class="history-empty">Aún no hay pagos registrados.</div>'
    const attendanceHtml = history.attendance.length
      ? history.attendance.map(item => `<div class="history-entry"><span class="history-entry-icon attendance"><i class="bi bi-check2"></i></span><div class="history-entry-main"><strong>${formatDate(item.date)}</strong><small>Asistencia registrada</small></div></div>`).join('')
      : '<div class="history-empty">Aún no hay asistencias registradas.</div>'
    const outstandingBalance = history.monthlyFees.reduce((total, fee) => total + Math.max(0, fee.amount - fee.paidAmount), 0)
    container.innerHTML = `<div class="history-summary"><div><span>Asistencias</span><strong>${history.attendance.length}</strong></div><div><span>Pagos registrados</span><strong>${history.payments.length}</strong></div><div><span>Saldo actual</span><strong>${money(outstandingBalance)}</strong></div></div>
      <div class="history-columns">
        <section class="history-section"><h3><i class="bi bi-calendar-check"></i> Asistencia</h3>${attendanceHtml}</section>
        <section class="history-section"><h3><i class="bi bi-cash-stack"></i> Pagos</h3>${paymentsHtml}</section>
        <section class="history-section history-fees"><h3><i class="bi bi-receipt"></i> Mensualidades</h3>${feesHtml}</section>
      </div>`
  }).catch(error => {
    const container = document.querySelector('#memberHistoryContent')
    if (container) container.innerHTML = `<div class="history-error" role="alert">No se pudo cargar el historial: ${escapeHtml(error instanceof Error ? error.message : 'error desconocido')}</div>`
  })
}
function openMemberModal() {
  modal(`<div class="modal-header-custom"><div><p>Nuevo registro</p><h2>Inscribir miembro</h2></div><button type="button" data-close><i class="bi bi-x-lg"></i></button></div>
    <form id="memberForm"><div class="row g-3">
      <div class="col-md-6"><label>Nombre</label><input class="form-control" name="name" required></div>
      <div class="col-md-6"><label>Apellidos</label><input class="form-control" name="surname" required></div>
      <div class="col-md-6"><label>Teléfono</label><input class="form-control" name="phone" placeholder="+591 7..." required></div>
      <div class="col-md-6"><label>Número de carnet</label><input class="form-control" name="carnet" required></div>
      <div class="col-md-6"><label>Categoría</label><select class="form-select" name="category">${categories.map(category => `<option>${escapeHtml(category)}</option>`).join('')}</select></div>
      <div class="col-md-6"><label>Mensualidad (Bs)</label><input class="form-control" name="monthlyFee" type="number" min="0" step="0.01" required></div>
      <div class="col-md-6"><label>Fecha de vencimiento</label><input class="form-control" name="dueDate" type="date" value="${addDays(today(), 30)}" required></div>
    </div><div class="modal-actions"><button type="button" class="btn btn-light" data-close>Cancelar</button><button type="submit" class="btn btn-primary">Guardar miembro</button></div></form>`)
  document.querySelector('#memberForm')?.addEventListener('submit', async event => {
    event.preventDefault()
    const values = new FormData(event.target as HTMLFormElement)
    const carnet = String(values.get('carnet')).trim()
    if (data.members.some(member => member.carnet.toLowerCase() === carnet.toLowerCase())) { alert('Ya existe un miembro con ese carnet.') ; return }
    const button = (event.currentTarget as HTMLFormElement).querySelector('button[type="submit"]') as HTMLButtonElement | null
    if (button) button.disabled = true
    try {
      await createMember({
        name: String(values.get('name')).trim(),
        surname: String(values.get('surname')).trim(),
        phone: String(values.get('phone')).trim(),
        carnet,
        category: String(values.get('category')),
        monthlyFee: Number(values.get('monthlyFee')),
        dueDate: String(values.get('dueDate')),
      })
      await refreshData()
      closeModal()
      renderMembers()
    } catch (error) {
      alert(`No se pudo guardar el miembro: ${error instanceof Error ? error.message : 'Error desconocido'}`)
      if (button) button.disabled = false
    }
  })
}

function renderAttendance() {
  const todayList = data.attendance.filter(item => item.date === today())
  shell(`
    <div class="page-heading"><div><p>Control diario</p><h1>Asistencia</h1></div><button class="btn btn-primary" id="registerAttendance"><i class="bi bi-person-check"></i> Registrar asistencia</button></div>
    <div class="row g-3"><div class="col-lg-8"><div class="panel"><div class="panel-heading"><h2>Asistencias de hoy</h2><span>${formatDate(today())}</span></div>${attendanceTable(todayList)}</div></div><div class="col-lg-4"><div class="panel attendance-summary"><i class="bi bi-calendar2-check"></i><strong>${todayList.length}</strong><span>Jugadores presentes</span></div></div></div>`)
  document.querySelector('#registerAttendance')?.addEventListener('click', openAttendanceModal)
}
function renderAttendanceQr() {
  const attendanceUrl = new URL(`${import.meta.env.BASE_URL}public-attendance.html`, window.location.origin).toString()
  shell(`<div class="page-heading"><div><p>Autoregistro</p><h1>QR de asistencia</h1></div></div>
    <section class="qr-admin-layout">
      <div class="qr-admin-copy"><span class="qr-admin-kicker"><i class="bi bi-qr-code"></i> Acceso público</span><h2>Un código para todo el equipo</h2><p>Los jugadores escanean el QR, buscan su carnet y confirman su asistencia. Solo se muestra nombre y categoría; no se exponen teléfonos ni datos de pagos.</p><ol><li>Imprime o muestra este código en el ingreso.</li><li>El jugador escribe su número de carnet.</li><li>Confirma su ficha y registra la asistencia del día.</li></ol><a id="attendanceUrl" class="qr-public-link" href="${escapeHtml(attendanceUrl)}" target="_blank" rel="noopener">${escapeHtml(attendanceUrl)}</a>      <div class="qr-admin-actions"><button class="btn btn-primary" id="downloadQr" type="button" disabled><i class="bi bi-download"></i> Descargar QR</button><button class="btn btn-outline-secondary" id="copyQrLink" type="button"><i class="bi bi-link-45deg"></i> Copiar enlace</button></div><div class="qr-copy-feedback" id="qrFeedback" role="status"></div></div>
      <div class="qr-preview-card"><div class="qr-canvas-wrap"><canvas id="attendanceQrCanvas" aria-label="Código QR público de asistencia"></canvas></div><strong>Escanea para registrar</strong><span>Asistencia · Academia de Fútbol</span></div>
    </section>`)
  const canvas = document.querySelector<HTMLCanvasElement>('#attendanceQrCanvas')!
  const downloadButton = document.querySelector<HTMLButtonElement>('#downloadQr')!
  void QRCode.toCanvas(canvas, attendanceUrl, { width: 248, margin: 2, color: { dark: '#34393D', light: '#FFFFFF' }, errorCorrectionLevel: 'M' })
    .then(() => { downloadButton.disabled = false })
    .catch(error => {
      document.querySelector('#qrFeedback')!.textContent = `No se pudo generar el QR: ${error instanceof Error ? error.message : 'error desconocido'}`
    })
  document.querySelector('#downloadQr')?.addEventListener('click', () => {
    if (downloadButton.disabled) return
    const link = document.createElement('a')
    link.download = 'qr-asistencia-academia.png'
    link.href = canvas.toDataURL('image/png')
    link.click()
  })
  document.querySelector('#copyQrLink')?.addEventListener('click', async () => {
    const feedback = document.querySelector('#qrFeedback')!
    try {
      await navigator.clipboard.writeText(attendanceUrl)
      feedback.textContent = 'Enlace copiado.'
    } catch (error) {
      feedback.textContent = `No se pudo copiar el enlace: ${error instanceof Error ? error.message : 'error desconocido'}`
    }
  })
}
function attendanceTable(list: Attendance[]) {
  if (!list.length) return '<div class="empty-state"><i class="bi bi-calendar-x"></i><p>No hay asistencias registradas hoy.</p></div>'
  return `<div class="table-responsive"><table class="table app-table"><thead><tr><th>Jugador</th><th>Carnet</th><th>Categoría</th><th>Fecha</th></tr></thead><tbody>${list.map(item => {
    const member = memberById(item.memberId)
    return member ? `<tr><td><strong>${escapeHtml(memberName(member))}</strong></td><td>${escapeHtml(member.carnet)}</td><td>${escapeHtml(member.category)}</td><td>${formatDate(item.date)}</td></tr>` : ''
  }).join('')}</tbody></table></div>`
}
function openAttendanceModal() {
  modal(`<div class="modal-header-custom"><div><p>Control de asistencia</p><h2>Buscar por carnet</h2></div><button type="button" data-close><i class="bi bi-x-lg"></i></button></div>
    <form id="attendanceForm"><label>Número de carnet</label><div class="input-group"><input class="form-control" id="carnetInput" autocomplete="off" required><button class="btn btn-primary" type="submit">Buscar</button></div><div id="attendanceResult"></div></form>`)
  document.querySelector('#attendanceForm')?.addEventListener('submit', event => {
    event.preventDefault()
    const carnet = (document.querySelector('#carnetInput') as HTMLInputElement).value.trim().toLowerCase()
    const member = data.members.find(item => item.carnet.toLowerCase() === carnet)
    const result = document.querySelector('#attendanceResult')!
    if (!member) { result.innerHTML = '<div class="alert alert-danger mt-3">No se encontró un miembro con ese carnet.</div>'; return }
    const exists = data.attendance.some(item => item.memberId === member.id && item.date === today())
    result.innerHTML = `<div class="member-confirm mt-3"><div><strong>${escapeHtml(memberName(member))}</strong><span>${escapeHtml(member.category)} · Carnet ${escapeHtml(member.carnet)}</span></div>${exists ? '<span class="status secondary">Ya registrada hoy</span>' : '<button class="btn btn-success" id="confirmAttendance" type="button">Confirmar</button>'}</div>`
    document.querySelector('#confirmAttendance')?.addEventListener('click', async event => {
      const button = event.currentTarget as HTMLButtonElement
      button.disabled = true
      try {
        await createAttendance(member.id)
        await refreshData()
        closeModal()
        renderAttendance()
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error desconocido'
        result.innerHTML = `<div class="alert alert-warning mt-3">${escapeHtml(message.includes('duplicate key') ? 'La asistencia ya estaba registrada hoy.' : `No se pudo registrar la asistencia: ${message}`)}</div>`
      }
    })
  })
}

function renderPayments() {
  shell(`
    <div class="page-heading"><div><p>Cobros</p><h1>Mensualidades</h1></div><button class="btn btn-primary" id="newPayment"><i class="bi bi-cash"></i> Registrar pago</button></div>
    <div class="row g-3 mb-3">${stat('bi-cash-stack', money(data.payments.reduce((sum, payment) => sum + payment.amount, 0)), 'Cobrado registrado', 'verde')}${stat('bi-exclamation-circle', data.members.filter(member => balance(member) > 0).length, 'Mensualidades pendientes', 'naranja')}</div>
    <div class="panel"><div class="panel-heading"><h2>Historial de pagos</h2></div>${paymentsTable()}</div>`)
  document.querySelector('#newPayment')?.addEventListener('click', openPaymentModal)
}
function paymentsTable() {
  if (!data.payments.length) return '<div class="empty-state"><i class="bi bi-cash-stack"></i><p>Aún no hay pagos registrados.</p></div>'
  return `<div class="table-responsive"><table class="table app-table"><thead><tr><th>Jugador</th><th>Fecha</th><th>Monto</th><th>Método</th></tr></thead><tbody>${data.payments.slice().reverse().map(payment => {
    const member = memberById(payment.memberId)
    return `<tr><td><strong>${member ? escapeHtml(memberName(member)) : 'Miembro eliminado'}</strong></td><td>${formatDate(payment.date)}</td><td><strong>${money(payment.amount)}</strong></td><td>${escapeHtml(payment.method)}</td></tr>`
  }).join('')}</tbody></table></div>`
}
function openPaymentModal() {
  if (!data.members.length) { alert('Primero registra al menos un miembro.'); view = 'members'; render(); return }
  modal(`<div class="modal-header-custom"><div><p>Registro financiero</p><h2>Nuevo pago</h2></div><button type="button" data-close><i class="bi bi-x-lg"></i></button></div>
    <form id="paymentForm"><div class="row g-3"><div class="col-md-12"><label>Miembro</label><select class="form-select" name="memberId">${data.members.map(member => `<option value="${escapeHtml(member.id)}">${escapeHtml(memberName(member))} · ${escapeHtml(member.category)} · Saldo ${money(balance(member))}</option>`).join('')}</select></div><div class="col-md-6"><label>Fecha</label><input class="form-control" name="date" type="date" value="${today()}" required></div><div class="col-md-6"><label>Monto (Bs)</label><input class="form-control" name="amount" type="number" min="0.01" step="0.01" required></div><div class="col-md-12"><label>Método</label><select class="form-select" name="method"><option>Efectivo</option><option>QR bancario</option></select></div></div><div class="modal-actions"><button type="button" class="btn btn-light" data-close>Cancelar</button><button type="submit" class="btn btn-primary">Registrar pago</button></div></form>`)
  document.querySelector('#paymentForm')?.addEventListener('submit', async event => {
    event.preventDefault()
    const values = new FormData(event.target as HTMLFormElement)
    const memberId = String(values.get('memberId'))
    const amount = Number(values.get('amount'))
    const method = values.get('method') === 'Efectivo' ? 'cash' : 'bank_qr'
    const button = (event.currentTarget as HTMLFormElement).querySelector('button[type="submit"]') as HTMLButtonElement | null
    if (button) button.disabled = true
    try {
      await createPayment({ memberId, amount, method, date: String(values.get('date')) })
      await refreshData()
      closeModal()
      renderPayments()
    } catch (error) {
      alert(`No se pudo registrar el pago: ${error instanceof Error ? error.message : 'Error desconocido'}`)
      if (button) button.disabled = false
    }
  })
}

function renderReminders() {
  const reminderList = buildReminders()
  shell(`
    <div class="page-heading"><div><p>Notificaciones</p><h1>Recordatorios de WhatsApp</h1></div><button class="btn btn-primary" id="generateReminders"><i class="bi bi-arrow-repeat"></i> Generar pendientes</button></div>
    <div class="alert alert-warning"><i class="bi bi-info-circle"></i> La integración automática requiere credenciales de WhatsApp Cloud API o Twilio. Este panel prepara y registra los mensajes para enviarlos por la API configurada.</div>
    <div class="panel"><div class="panel-heading"><h2>Mensajes programados</h2></div>${remindersTable(reminderList)}</div>`)
  document.querySelector('#generateReminders')?.addEventListener('click', () => {
    renderReminders()
  })
}
function buildReminders() {
  const generated: Reminder[] = []
  data.members.forEach(member => {
    if (balance(member) <= 0) return
    if (member.dueDate === today()) generated.push({ id: uid(), memberId: member.id, type: 'Vence hoy', date: today(), status: 'Pendiente' })
    if (member.dueDate === addDays(today(), 3)) generated.push({ id: uid(), memberId: member.id, type: '3 días antes', date: today(), status: 'Pendiente' })
  })
  return generated
}
function remindersTable(list: Reminder[]) {
  if (!list.length) return '<div class="empty-state"><i class="bi bi-whatsapp"></i><p>No hay recordatorios pendientes.</p></div>'
  return `<div class="table-responsive"><table class="table app-table"><thead><tr><th>Miembro</th><th>Mensaje</th><th>Fecha</th><th>Estado</th><th></th></tr></thead><tbody>${list.map(reminder => {
    const member = memberById(reminder.memberId)
    if (!member) return ''
    return `<tr><td><strong>${escapeHtml(memberName(member))}</strong><small>${escapeHtml(member.phone)}</small></td><td>Mensualidad de ${escapeHtml(memberName(member))}. Vencimiento: ${formatDate(member.dueDate)}.</td><td>${formatDate(reminder.date)}</td><td><span class="status ${reminder.status === 'Enviado' ? 'success' : 'secondary'}">${reminder.status}</span></td><td><a class="btn btn-sm btn-outline-success" target="_blank" rel="noopener" href="https://wa.me/${member.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola, le informamos que la mensualidad de ${memberName(member)} ${reminder.type === 'Vence hoy' ? 'vence hoy' : 'vence en 3 días'}. Fecha de vencimiento: ${formatDate(member.dueDate)}. Muchas gracias.`)}"><i class="bi bi-whatsapp"></i> Abrir</a></td></tr>`
  }).join('')}</tbody></table></div>`
}

function renderReports() {
  const categoriesCount = categories.map(category => ({ category, count: data.members.filter(member => member.category === category).length }))
  shell(`<div class="page-heading"><div><p>Análisis</p><h1>Reportes</h1></div><button class="btn btn-primary" id="downloadCsv"><i class="bi bi-download"></i> Exportar CSV</button></div>
    <div class="row g-3">${stat('bi-person-badge', data.members.length, 'Inscritos totales', 'plomo')}${stat('bi-person-check', data.members.filter(member => member.status === 'Activo').length, 'Activos', 'verde')}${stat('bi-calendar-check', data.attendance.length, 'Asistencias registradas', 'azul')}${stat('bi-cash-stack', money(data.payments.reduce((sum, payment) => sum + payment.amount, 0)), 'Ingresos totales', 'naranja')}</div>
    <div class="panel mt-3"><div class="panel-heading"><h2>Miembros por categoría</h2></div><div class="table-responsive"><table class="table app-table"><thead><tr><th>Categoría</th><th>Cantidad</th></tr></thead><tbody>${categoriesCount.map(item => `<tr><td>${escapeHtml(item.category)}</td><td><strong>${item.count}</strong></td></tr>`).join('')}</tbody></table></div></div>`)
  document.querySelector('#downloadCsv')?.addEventListener('click', exportCsv)
}
function exportCsv() {
  const rows = [['Nombre','Apellidos','Carnet','Telefono','Categoria','Mensualidad','Vencimiento','Estado'], ...data.members.map(member => [member.name, member.surname, member.carnet, member.phone, member.category, member.monthlyFee, formatDate(member.dueDate), member.status])]
  const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  link.download = `miembros-${today()}.csv`
  link.click()
  URL.revokeObjectURL(link.href)
}
function renderSettings() {
  const projectUrl = new URL(supabaseProjectUrl).host
  shell(`<div class="page-heading"><div><p>Sistema</p><h1>Configuración</h1></div></div><div class="panel p-4"><h2>Datos institucionales</h2><p class="text-secondary">Conectado al proyecto Supabase ${projectUrl}. Los datos administrativos se cargan desde PostgreSQL.</p><div class="row g-3 mt-1"><div class="col-md-6"><label>Nombre de la academia</label><input class="form-control" value="Academia de Fútbol" readonly></div><div class="col-md-6"><label>Moneda</label><input class="form-control" value="Bolivianos (Bs)" readonly></div><div class="col-md-6"><label>Zona horaria</label><input class="form-control" value="America/La_Paz" readonly></div><div class="col-md-6"><label>Integración WhatsApp</label><input class="form-control" value="Pendiente de configurar proveedor y cron" readonly></div></div></div>`)
}

function modal(content: string) {
  const element = document.createElement('div')
  element.className = 'modal-backdrop-custom'
  element.innerHTML = `<div class="modal-card">${content}</div>`
  document.body.appendChild(element)
  element.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', closeModal))
}
function closeModal() {
  document.querySelector('.modal-backdrop-custom')?.remove()
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || !session) renderLogin()
})

async function boot() {
  try {
    const { data: sessionData, error } = await supabase.auth.getSession()
    if (error) throw error
    if (!sessionData.session) {
      renderLogin()
      return
    }
    await initializeApp()
  } catch (error) {
    app.innerHTML = `<main class="login-page"><section class="login-card"><h1>No se pudo iniciar</h1><p>${escapeHtml(error instanceof Error ? error.message : 'Error al conectar con Supabase.')}</p><button id="retryBoot" class="btn btn-primary">Intentar de nuevo</button></section></main>`
    document.querySelector('#retryBoot')?.addEventListener('click', () => void boot())
  }
}

void boot()

