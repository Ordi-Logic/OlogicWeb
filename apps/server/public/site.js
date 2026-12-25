// Script du site public : menu mobile et envoi des formulaires sans rechargement.
document.documentElement.classList.add('js');

document.addEventListener('click', (e) => {
  const button = e.target.closest?.('.ol-menu-toggle');
  if (!button) return;
  const nav = document.getElementById(button.getAttribute('aria-controls'));
  const open = nav?.classList.toggle('is-open') ?? false;
  button.setAttribute('aria-expanded', String(open));
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest?.('.ol-form');
  if (!form) return;
  e.preventDefault();
  const status = form.querySelector('.ol-form-status');
  const button = form.querySelector('[type=submit]');
  const show = (state, text) => {
    status.dataset.state = state;
    status.textContent = text;
  };
  button.disabled = true;
  try {
    const res = await fetch(form.action, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams(new FormData(form)) });
    const body = await res.json();
    if (res.ok) {
      form.reset();
      show('ok', body.message);
    } else {
      const fields = Object.entries(body.fields ?? {}).map(([name, message]) => {
        const input = form.elements[name];
        const el = input instanceof RadioNodeList ? input[0] : input;
        const label = el?.closest('fieldset')?.querySelector('legend') ?? el?.labels?.[0];
        return `${label?.textContent.replace('*', '').trim() ?? name} : ${message}`;
      });
      show('error', [body.error, ...fields].join(' '));
    }
  } catch {
    show('error', "L'envoi a échoué. Vérifiez votre connexion et réessayez.");
  } finally {
    button.disabled = false;
  }
});
