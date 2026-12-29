import{t}from"./supabase-Dqhf7lFJ.js";var e=document.querySelector(`#public-attendance-app`),n=``,r=``;function i(t){return t.replace(/[&<>"']/g,t=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[t])}function a(t){e.innerHTML=`
    <main class="public-attendance-page">
      <section class="public-attendance-card">
        <div class="public-attendance-brand"><span><i class="bi bi-shield-fill"></i></span><div><strong>Academia de Fútbol</strong><small>Control de asistencia</small></div></div>
        <div class="public-attendance-content">${t}</div>
        <footer class="public-attendance-footer">Tus datos se usan únicamente para registrar la asistencia de hoy.</footer>
      </section>
    </main>`}function o(t=``){r=``,a(`
    <div class="public-attendance-heading"><span class="public-kicker">Bienvenido al entrenamiento</span><h1>Registra tu asistencia</h1><p>Escribe tu número de carnet para buscar tu ficha.</p></div>
    ${t?`<div class="alert alert-warning" role="status">${i(t)}</div>`:``}
    <form id="publicSearchForm">
      <label for="publicCarnet">Número de carnet</label>
      <div class="public-search-control"><i class="bi bi-person-vcard"></i><input id="publicCarnet" name="carnet" inputmode="text" autocomplete="off" minlength="4" maxlength="20" required placeholder="Ej. 12345678"><button type="submit" aria-label="Buscar carnet"><i class="bi bi-arrow-right"></i></button></div>
      <div id="publicSearchError" class="public-error" role="alert"></div>
    </form>
  `),document.querySelector(`#publicSearchForm`)?.addEventListener(`submit`,s)}async function s(e){e.preventDefault();let s=e.currentTarget,u=s.querySelector(`button[type="submit"]`),d=s.elements.namedItem(`carnet`),f=document.querySelector(`#publicSearchError`),p,m;n=d.value.trim().toUpperCase(),u.disabled=!0,f.textContent=``;try{let e=await t.functions.invoke(`public-attendance`,{body:{action:`lookup`,carnet:n}});p=e.data,m=e.error}catch{u.disabled=!1,f.textContent=`No se pudo consultar la asistencia. Verifica tu conexión y vuelve a intentar.`;return}u.disabled=!1,m||!p?f.textContent=`No se pudo consultar la asistencia. Verifica tu conexión y vuelve a intentar.`:p.status===`rate_limited`?f.textContent=`Se alcanzó el límite de intentos. Espera unos minutos antes de volver a buscar.`:p.status===`not_found`?f.textContent=`No se encontró un jugador activo con ese carnet. Verifica el número e inténtalo otra vez.`:p.status===`already_attended`?c(p.player):!p.player||!p.confirmationToken?f.textContent=`No se pudo completar la búsqueda. Inténtalo nuevamente.`:(r=p.confirmationToken,function(t){a(`
    <div class="public-attendance-heading"><span class="public-kicker">Confirma tus datos</span><h1>¿Eres tú?</h1><p>Revisa la ficha antes de registrar la asistencia.</p></div>
    <div class="public-player-preview"><span class="public-player-avatar"><i class="bi bi-person-fill"></i></span><div><strong>${i(t.name)}</strong><small>${i(t.category)}</small></div></div>
    <div class="public-confirm-actions"><button class="public-back-button" id="searchAgain" type="button">No soy yo</button><button class="public-confirm-button" id="confirmAttendance" type="button"><i class="bi bi-check2"></i> Confirmar asistencia</button></div>
    <div class="public-error" id="publicConfirmError" role="alert"></div>
  `),document.querySelector(`#searchAgain`)?.addEventListener(`click`,()=>o()),document.querySelector(`#confirmAttendance`)?.addEventListener(`click`,l)}(p.player))}function c(t){a(`
    <div class="public-result-icon already"><i class="bi bi-check2-circle"></i></div>
    <div class="public-attendance-heading result-heading"><span class="public-kicker">Asistencia de hoy</span><h1>Ya estás registrado</h1><p>${t?i(t.name)+`, tu asistencia ya figura para la jornada de hoy.`:`La asistencia de hoy ya fue registrada.`}</p></div>
    <button class="public-confirm-button public-full-button" id="backToSearch" type="button">Volver</button>
  `),document.querySelector(`#backToSearch`)?.addEventListener(`click`,()=>o())}async function l(e){let i=e.currentTarget,s=document.querySelector(`#publicConfirmError`),l,u;i.disabled=!0;try{let e=await t.functions.invoke(`public-attendance`,{body:{action:`confirm`,carnet:n,confirmationToken:r}});l=e.data,u=e.error}catch{i.disabled=!1,s.textContent=`No se pudo registrar la asistencia. Vuelve a buscar tu carnet.`;return}i.disabled=!1,u||!l?s.textContent=`No se pudo registrar la asistencia. Vuelve a buscar tu carnet.`:l.status===`rate_limited`?s.textContent=`Se alcanzó el límite de intentos. Espera unos minutos y vuelve a buscar tu carnet.`:l.status===`registered`?(a(`
    <div class="public-result-icon success"><i class="bi bi-check-lg"></i></div>
    <div class="public-attendance-heading result-heading"><span class="public-kicker">Asistencia registrada</span><h1>¡Listo!</h1><p>Tu asistencia de hoy quedó confirmada. Que tengas un gran entrenamiento.</p></div>
    <button class="public-confirm-button public-full-button" id="finishAttendance" type="button">Finalizar</button>
  `),document.querySelector(`#finishAttendance`)?.addEventListener(`click`,()=>o())):l.status===`already_attended`?c():s.textContent=`La confirmación venció. Vuelve a buscar tu carnet.`}o();