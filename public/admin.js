document.querySelectorAll('[data-confirm]').forEach((f) => f.addEventListener('submit', (e) => { if (!confirm(f.dataset.confirm)) e.preventDefault(); }));
// Stop a second click while the first is still working
document.querySelectorAll('[data-once]').forEach((f) => f.addEventListener('submit', (e) => { if (e.defaultPrevented) return; const b = f.querySelector('button'); setTimeout(() => { b.disabled = true; b.textContent = 'Working…'; }); }));
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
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
  const cuts = new Set(shots.dataset.cuts.split(',').filter(Boolean));
  const originals = new Map(); // photo id -> the untouched picture, while this page is open
  let busy = false;
  const say = (t, kind = '') => { status.textContent = t; status.className = `aimsg ${kind}`; };
  const pounds = () => { const oz = +ed.weight_oz.value; $('[data-pounds]').textContent = oz > 0 ? `That’s ${(oz / 16).toFixed(1).replace('.0', '')} lb` : '16 oz is 1 lb'; };
  const draw = () => {
    ed.photos.value = ids.join(','); shots.textContent = '';
    ids.forEach((id, n) => {
      const d = document.createElement('div'); const img = document.createElement('img'); const x = document.createElement('button');
      img.src = `/photo/${id}/thumb`; img.alt = `Photo ${n + 1}`; x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', `Remove photo ${n + 1}`);
      x.onclick = () => { if (!busy) { ids = ids.filter((y) => y !== id); draw(); } }; d.append(img, x);
      if (!cuts.has(id) || originals.has(id)) {
        const t = document.createElement('button'); t.type = 'button'; t.className = 'bg';
        t.textContent = cuts.has(id) ? 'Bring the background back' : 'Remove the background';
        t.onclick = () => { if (!busy) swap(id); }; d.append(t);
      }
      shots.append(d);
    });
  };
  const lock = (on) => { busy = on; describeBtn.disabled = on || !aiOn; camera.disabled = on; };
  const post = async (url, opts) => {
    let r; try { r = await fetch(url, { method: 'POST', ...opts }); } catch { throw new Error('No connection. Check your internet and try again.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'That didn’t work. Try again.');
    return j;
  };
  // Shrink on the device first: phone photos are bigger than most hosts accept.
  const shrink = async (file) => {
    let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error('That photo couldn’t be read. Use a JPG or PNG.'); }
    const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
  };
  let worker; let jobs = 0;
  const cutOut = (blob) => new Promise((ok) => {
    try { worker ||= new Worker('/cutout/worker.js'); } catch { return ok(null); }
    const id = ++jobs; const end = (v) => { clearTimeout(t); worker?.removeEventListener('message', got); ok(v); };
    const got = ({ data }) => { if (data.id === id) { if (data.error) console.warn('Background removal:', data.error); end(data.blob || null); } };
    const t = setTimeout(() => { worker?.terminate(); worker = null; end(null); }, 120_000);
    worker.onerror = () => { worker = null; end(null); };
    worker.addEventListener('message', got); worker.postMessage({ id, blob });
  });
  const send = async (blob, cutout) => {
    const fd = new FormData(); fd.append('cutout', cutout ? '1' : ''); fd.append('photo', blob, 'photo');
    const p = await post('/admin/api/photos', { body: fd }); if (p.cutout) cuts.add(p.id); return p.id;
  };
  async function swap(id) {
    lock(true);
    try {
      let blob; let next;
      if (cuts.has(id)) { blob = originals.get(id); next = await send(blob, false); } else {
        say('Removing the background…', 'busy');
        blob = originals.get(id) || await shrink(await (await fetch(`/photo/${id}/full`)).blob());
        const cut = await cutOut(blob);
        if (!cut) return say('Couldn’t find the item in that photo. Try a plainer background with more light.', 'bad');
        next = await send(cut, true);
      }
      originals.set(next, blob); ids = ids.map((y) => (y === id ? next : y)); draw(); say('');
    } catch (e) { say(e.message, 'bad'); } finally { lock(false); }
  }
  async function describe(extra = '') {
    if (!ids.length) return say('Add a photo first.', 'bad');
    lock(true); say('Looking at your photo…', 'busy');
    try {
      const d = await post('/admin/api/describe', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids, hint: $('[data-hint]').value }) });
      for (const k of ['title', 'description', 'category', 'condition', 'price', 'weight_oz']) ed[k].value = d[k];
      ed.pickup_only.checked = d.pickup_only; pounds();
      $('[data-range]').textContent = `AI suggests $${d.price_low} to $${d.price_high}`;
      say(`Filled out. Check it, fix anything, then put it on the table.${d.heads_up ? ` Heads up: ${d.heads_up}` : ''}${extra}`);
    } catch (e) { say(e.message, 'bad'); } finally { lock(false); }
  }
  camera.addEventListener('change', async () => {
    const files = [...camera.files].slice(0, 6 - ids.length); camera.value = '';
    if (!files.length) return say('Six photos is the most an item can have.', 'bad');
    lock(true); let kept = 0;
    try {
      for (const [n, f] of files.entries()) {
        const of = files.length > 1 ? ` (${n + 1} of ${files.length})` : '';
        say(`Removing the background${of}… The first time takes a little longer.`, 'busy');
        const blob = await shrink(f); const cut = await cutOut(blob); if (!cut) kept++;
        const id = await send(cut || blob, Boolean(cut)); originals.set(id, blob); ids = ids.concat(id); draw();
      }
      say('');
    } catch (e) { return say(e.message, 'bad'); } finally { lock(false); }
    // Only fill in by itself on a blank form, so it never overwrites your typing.
    const note = kept ? ' The background stayed on a photo where the item wasn’t clear.' : '';
    if (aiOn && !ed.title.value && !ed.description.value) await describe(note); else if (note) say(note.trim());
  });
  describeBtn.addEventListener('click', () => {
    if ((ed.title.value || ed.description.value) && !confirm('Replace what’s in the form with a new AI description?')) return;
    describe();
  });
  ed.addEventListener('submit', (e) => { if (busy) { e.preventDefault(); say('Wait for the photos to finish first.', 'bad'); } });
  ed.weight_oz.addEventListener('input', pounds); pounds(); draw();
}
