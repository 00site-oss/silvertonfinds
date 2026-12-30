document.querySelectorAll('[data-confirm]').forEach((f) => f.addEventListener('submit', (e) => { if (!confirm(f.dataset.confirm)) e.preventDefault(); }));
document.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => print()));
document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
  const s = b.querySelector('small'); const old = b.dataset.label || (b.dataset.label = s.textContent);
  try { await navigator.clipboard.writeText(b.dataset.copy); s.textContent = 'Copied'; } catch { s.textContent = 'Select and copy by hand'; }
  setTimeout(() => { s.textContent = old; }, 1500);
}));

const ed = document.querySelector('[data-editor]');
if (ed) {
  const $ = (s) => ed.querySelector(s);
  const status = $('[data-status]'); const describeBtn = $('[data-describe]'); const camera = $('[data-camera]'); const shots = $('[data-shots]');
  const aiOn = !describeBtn.disabled;
  let ids = ed.photos.value ? ed.photos.value.split(',') : [];
  let busy = false;
  const say = (t, kind = '') => { status.textContent = t; status.className = `aimsg ${kind}`; };
  const pounds = () => { const oz = +ed.weight_oz.value; $('[data-pounds]').textContent = oz > 0 ? `That’s ${(oz / 16).toFixed(1).replace('.0', '')} lb` : '16 oz is 1 lb'; };
  const draw = () => {
    ed.photos.value = ids.join(','); shots.textContent = '';
    ids.forEach((id, n) => {
      const d = document.createElement('div'); const img = document.createElement('img'); const x = document.createElement('button');
      img.src = `/photo/${id}/thumb`; img.alt = `Photo ${n + 1}`; x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', `Remove photo ${n + 1}`);
      x.onclick = () => { ids = ids.filter((y) => y !== id); draw(); }; d.append(img, x); shots.append(d);
    });
  };
  const lock = (on) => { busy = on; describeBtn.disabled = on || !aiOn; camera.disabled = on; };
  const post = async (url, opts) => {
    let r; try { r = await fetch(url, { method: 'POST', ...opts }); } catch { throw new Error('No connection. Check your internet and try again.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'That didn’t work. Try again.');
    return j;
  };
  async function describe() {
    if (!ids.length) return say('Add a photo first.', 'bad');
    lock(true); say('Looking at your photo…', 'busy');
    try {
      const d = await post('/admin/api/describe', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids, hint: $('[data-hint]').value }) });
      for (const k of ['title', 'description', 'category', 'condition', 'price', 'weight_oz']) ed[k].value = d[k];
      ed.pickup_only.checked = d.pickup_only; pounds();
      $('[data-range]').textContent = `AI suggests $${d.price_low} to $${d.price_high}`;
      say(`Filled out. Check it, fix anything, then put it on the table.${d.heads_up ? ` Heads up: ${d.heads_up}` : ''}`);
    } catch (e) { say(e.message, 'bad'); } finally { lock(false); }
  }
  camera.addEventListener('change', async () => {
    const files = [...camera.files].slice(0, 6 - ids.length); camera.value = '';
    if (!files.length) return say('Six photos is the most an item can have.', 'bad');
    lock(true); say('Adding photos…', 'busy');
    try {
      const fd = new FormData(); files.forEach((f) => fd.append('photos', f));
      ids = ids.concat((await post('/admin/api/photos', { body: fd })).ids); draw(); say('');
    } catch (e) { return say(e.message, 'bad'); } finally { lock(false); }
    // Only fill in by itself on a blank form, so it never overwrites your typing.
    if (aiOn && !ed.title.value && !ed.description.value) describe();
  });
  describeBtn.addEventListener('click', () => {
    if ((ed.title.value || ed.description.value) && !confirm('Replace what’s in the form with a new AI description?')) return;
    describe();
  });
  ed.addEventListener('submit', (e) => { if (busy) { e.preventDefault(); say('Wait for the photos to finish first.', 'bad'); } });
  ed.weight_oz.addEventListener('input', pounds); pounds(); draw();
}
