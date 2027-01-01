(() => {
  const localApi = `${window.location.protocol}//${window.location.hostname}:5000/api/v1`;
  const defaultApi = window.location.port === '5173' ? localApi : `${window.location.origin}/api/v1`;
  const API = (window.W2W_API_BASE || localStorage.getItem('w2w-api-base') || defaultApi).replace(/\/$/, '');
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const categoryNames = { wet: 'Wet / organic', dry_combustible: 'Dry combustible', recyclable: 'Recyclable', ewaste: 'E-waste', mixed: 'Mixed material', hazardous: 'Hazardous' };
  const categoryColors = { wet: '#b9ce74', dry_combustible: '#eea486', recyclable: '#8cb9a4', ewaste: '#a5b7dc', mixed: '#d6c080', hazardous: '#d99195' };
  const statusNames = { reported: 'Reported', accepted: 'Accepted', collected: 'Collected', processed: 'Processed' };
  let csrfToken = '';

  async function request(path, options = {}) {
    const response = await fetch(`${API}${path}`, { credentials: 'include', ...options });
    let body;
    try { body = await response.json(); } catch { body = {}; }
    if (!response.ok) throw new Error(body.error?.message || `Request failed (${response.status}). Check the API connection and try again.`);
    return body.data;
  }
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }
  function showMessage(element, text, kind = '') {
    element.textContent = text;
    element.className = element.className.replace(/\b(is-error|is-success)\b/g, '').trim();
    if (kind) element.classList.add(kind);
  }
  function formatNumber(value) { return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(Number(value || 0)); }

  async function loadDashboard() {
    try {
      const data = await request('/dashboard');
      for (const key of ['reports', 'collected_kg', 'processed_kg', 'energy_kwh']) {
        const target = $(`[data-stat="${key}"]`);
        if (target) target.textContent = formatNumber(data.stats[key]);
      }
      const categories = Object.entries(data.collected_kg_by_category || {});
      const max = Math.max(1, ...categories.map(([, value]) => Number(value)));
      $('#category-list').innerHTML = categories.map(([id, value]) => `<div class="category-row"><span class="category-name"><i style="--category-color:${categoryColors[id] || '#9aab8d'}"></i>${escapeHtml(categoryNames[id] || id)}</span><span class="category-bar"><i style="--bar:${Math.max(value ? 5 : 0, Number(value) / max * 100)}%;--category-color:${categoryColors[id] || '#9aab8d'}"></i></span><b>${formatNumber(value)} <small>kg</small></b></div>`).join('');
    } catch {
      $('#category-list').innerHTML = '<div class="loading-line">Impact totals will appear when the API is available.</div>';
    }
  }

  const photoInput = $('#photo');
  photoInput.addEventListener('change', () => {
    const file = photoInput.files[0];
    if (!file) return;
    $('#upload-title').textContent = file.name;
    $('#upload-hint').textContent = `${(file.size / 1024 / 1024).toFixed(2)} MB · ready to report`;
    const preview = $('#upload-preview');
    preview.innerHTML = '';
    const img = document.createElement('img');
    img.alt = 'Selected waste photo preview';
    img.src = URL.createObjectURL(file);
    preview.append(img);
    $('.upload-box').classList.add('has-photo');
  });

  $('#locate-button').addEventListener('click', event => {
    const button = event.currentTarget;
    if (!navigator.geolocation) { button.textContent = 'Location unavailable'; return; }
    button.disabled = true;
    button.textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition(position => {
      $('#lat').value = position.coords.latitude.toFixed(6);
      $('#lng').value = position.coords.longitude.toFixed(6);
      button.textContent = '✓ Location added';
      button.classList.add('located');
      button.disabled = false;
    }, error => {
      button.disabled = false;
      button.textContent = error.code === 1 ? 'Allow location, then retry' : 'Could not locate · retry';
    }, { enableHighAccuracy: true, timeout: 10000 });
  });

  $('#report-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const result = $('#report-result');
    const button = $('.submit-button', form);
    const file = photoInput.files[0];
    if (file && file.size > 3 * 1024 * 1024) { showMessage(result, 'That photo is over 3 MB. Please choose a smaller image.', 'is-error'); return; }
    button.disabled = true;
    $('span:first-child', button).textContent = 'Sending report…';
    showMessage(result, '');
    try {
      const data = await request('/reports', { method: 'POST', body: new FormData(form) });
      const id = data.report?.id || data.report_id;
      const detail = id ? `Your report number is #${id}. Keep it handy to follow its progress.` : 'An open report is already being handled at this location.';
      showMessage(result, `${data.message} ${detail}`, 'is-success');
      if (!data.duplicate) { form.reset(); $('#upload-title').textContent = 'Drop a photo here'; $('#upload-hint').textContent = 'or click to browse · JPG, PNG, WEBP · max 3 MB'; $('#upload-preview').innerHTML = ''; $('.upload-box').classList.remove('has-photo'); }
      loadDashboard();
    } catch (error) { showMessage(result, error.message, 'is-error'); }
    finally { button.disabled = false; $('span:first-child', button).textContent = 'Send report'; }
  });

  $('#lookup-form').addEventListener('submit', async event => {
    event.preventDefault();
    const output = $('#lookup-result');
    output.textContent = 'Looking up…';
    output.className = '';
    try {
      const report = await request(`/reports/${encodeURIComponent($('#report-id').value)}`);
      const date = new Date(report.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      output.innerHTML = `<strong>#${report.id}</strong> · ${escapeHtml(categoryNames[report.category] || report.category)} · <b class="status-pill status-${escapeHtml(report.status)}">${escapeHtml(statusNames[report.status] || report.status)}</b><span>Reported ${escapeHtml(date)} · routed to ${escapeHtml(report.route)}</span>`;
    } catch (error) { output.textContent = error.message; output.classList.add('is-error'); }
  });

  function renderQueue(reports) {
    $('#queue-count').textContent = reports.length;
    if (!reports.length) { $('#queue-list').innerHTML = '<div class="queue-empty"><span>✳</span><strong>All clear for now.</strong><small>New community reports will show up here.</small></div>'; return; }
    $('#queue-list').innerHTML = reports.map(report => {
      const next = { reported: 'accepted', accepted: 'collected', collected: 'processed' }[report.status];
      const date = new Date(report.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      const photo = `${API}${report.photo_url}`;
      let action = '';
      if (next === 'accepted') action = `<button class="queue-action" data-action="accepted" data-id="${report.id}">Accept report <span>↗</span></button>`;
      if (next === 'collected') action = `<form class="queue-action-form" data-action="collected" data-id="${report.id}"><label>Collected kg<input type="number" name="kg" min="0.1" max="100000" step="0.1" required placeholder="0.0"></label><button class="queue-action">Record collection <span>↗</span></button></form>`;
      if (next === 'processed') action = `<form class="queue-action-form" data-action="processed" data-id="${report.id}" data-collected="${report.collected_kg}"><label>Processed kg<input type="number" name="kg" min="0.1" max="${report.collected_kg}" step="0.1" required placeholder="0.0"></label><label>Energy kWh<input type="number" name="kwh" min="0" max="100000" step="0.1" required placeholder="0.0"></label><button class="queue-action">Record outcome <span>↗</span></button></form>`;
      return `<article class="queue-card"><div class="queue-photo"><img src="${escapeHtml(photo)}" alt="Waste reported at location" loading="lazy" onerror="this.parentElement.innerHTML='<span>PHOTO<br>UNAVAILABLE</span>'"></div><div class="queue-details"><div class="queue-meta"><span class="status-pill status-${escapeHtml(report.status)}">${escapeHtml(statusNames[report.status] || report.status)}</span><span>REPORT #${report.id} · ${escapeHtml(date)}</span></div><h4>${escapeHtml(categoryNames[report.category] || report.category)}</h4><p class="route-line">ROUTE <b>${escapeHtml(report.route)}</b></p><p class="queue-note">${escapeHtml(report.note || 'No extra details provided.')}</p><div class="queue-location">⌖ ${Number(report.lat).toFixed(4)}, ${Number(report.lng).toFixed(4)} <span>·</span> severity ${report.severity}/3</div>${report.status !== 'reported' ? `<div class="weight-summary">${report.collected_kg ? `Collected <b>${formatNumber(report.collected_kg)} kg</b>` : ''} ${report.processed_kg ? ` · Processed <b>${formatNumber(report.processed_kg)} kg</b> · <b>${formatNumber(report.energy_kwh)} kWh</b>` : ''}</div>` : ''}</div><div class="queue-action-wrap">${action || '<span class="complete-mark">✓ COMPLETE</span>'}</div></article>`;
    }).join('');
  }
  async function loadQueue() {
    const list = $('#queue-list');
    list.innerHTML = '<div class="loading-line">Loading recovery queue…</div>';
    try {
      const status = $('#queue-status').value;
      renderQueue(await request(`/partner/reports${status ? `?status=${encodeURIComponent(status)}` : ''}`));
    } catch (error) {
      if (error.message.includes('login is required') || error.message.includes('Partner login')) {
        csrfToken = '';
        $('#partner-login').hidden = false;
        $('#partner-queue').hidden = true;
      }
      list.innerHTML = `<div class="loading-line is-error">${escapeHtml(error.message)}</div>`;
    }
  }
  $('#login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('button', event.currentTarget);
    button.disabled = true;
    try {
      const data = await request('/partner/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: $('#partner-pin').value }) });
      csrfToken = data.csrf_token;
      $('#partner-login').hidden = true;
      $('#partner-queue').hidden = false;
      $('#logout-button').hidden = false;
      $('#partner-pin').value = '';
      loadQueue();
    } catch (error) { showMessage($('#login-result'), error.message, 'is-error'); }
    finally { button.disabled = false; }
  });
  $('#queue-list').addEventListener('click', async event => {
    const button = event.target.closest('button[data-action="accepted"]');
    if (!button) return;
    button.disabled = true;
    try { await request(`/partner/reports/${button.dataset.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ status: 'accepted' }) }); loadQueue(); loadDashboard(); }
    catch (error) { button.disabled = false; window.alert(error.message); }
  });
  $('#queue-list').addEventListener('submit', async event => {
    const form = event.target.closest('.queue-action-form');
    if (!form) return;
    event.preventDefault();
    const button = $('button', form);
    button.disabled = true;
    const values = new FormData(form);
    const payload = form.dataset.action === 'collected' ? { status: 'collected', collected_kg: Number(values.get('kg')) } : { status: 'processed', processed_kg: Number(values.get('kg')), energy_kwh: Number(values.get('kwh')) };
    try { await request(`/partner/reports/${form.dataset.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(payload) }); loadQueue(); loadDashboard(); }
    catch (error) { button.disabled = false; window.alert(error.message); }
  });
  $('#queue-status').addEventListener('change', loadQueue);
  $('#refresh-queue').addEventListener('click', loadQueue);
  $('#logout-button').addEventListener('click', async () => {
    try { await request('/partner/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } }); } catch { /* Expired sessions still return to sign-in. */ }
    csrfToken = '';
    $('#partner-login').hidden = false;
    $('#partner-queue').hidden = true;
    $('#logout-button').hidden = true;
  });
  const menuButton = $('.menu-toggle');
  menuButton.addEventListener('click', () => {
    const open = menuButton.getAttribute('aria-expanded') !== 'true';
    menuButton.setAttribute('aria-expanded', String(open));
    $('.main-nav').classList.toggle('nav-open', open);
  });
  $$('.main-nav a').forEach(link => link.addEventListener('click', () => { menuButton.setAttribute('aria-expanded', 'false'); $('.main-nav').classList.remove('nav-open'); }));
  loadDashboard();
})();
