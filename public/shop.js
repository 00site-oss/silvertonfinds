// Photo gallery on item pages
document.querySelectorAll('[data-photo]').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault(); const m = document.getElementById('mainpic'); m.src = a.href; m.className = a.dataset.photo;
}));
// Checkout: hide the address for pickup and keep the total right
const form = document.querySelector('[data-checkout]');
if (form) {
  const usd = (c) => `$${(c / 100).toFixed(2)}`;
  const box = form.querySelector('[data-address]');
  const update = () => {
    const ship = form.delivery.value === 'ship';
    box.hidden = !ship; box.disabled = !ship;
    box.querySelectorAll('[data-need]').forEach((i) => { i.required = ship; });
    const cost = ship ? +form.dataset.ship : 0;
    form.querySelector('[data-shipping]').textContent = cost ? usd(cost) : 'Free';
    form.querySelector('[data-total]').textContent = usd(+form.dataset.sub + cost);
  };
  form.addEventListener('change', update); update();
}
