// Script du site public : menu mobile et sous-menus, lecture des vidéos au clic, tableaux (recherche, filtres, pages), carrousels, agrandissement des images, comptes à rebours, calendrier de l’agenda, barres latérales, copie du lien de partage et envoi des formulaires sans rechargement (avec vérification anti-robot) et fenêtres de formulaire.
document.documentElement.classList.add('js');
// Les quelques textes du script suivent la langue de la page.
const english = document.documentElement.lang.startsWith('en');
const say = (fr, en) => (english ? en : fr);

// Barres latérales : repli et largeur choisis par la personne, rétablis avant l'affichage de la page.
const root = document.documentElement;
const SIDES = ['left', 'right'];
const MIN_WIDTH = 180;
const MAX_WIDTH = 480;
const narrow = matchMedia('(max-width: 1023px)');
const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key, value) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* stockage refusé */ } };
const clampWidth = (width) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));
const setState = (side, state) => {
  root.classList.toggle(`ol-${side}-open`, state === 'open');
  root.classList.toggle(`ol-${side}-closed`, state === 'closed');
};
const setWidth = (side, width) => {
  if (width === null) root.style.removeProperty(`--ol-${side}-width`);
  else root.style.setProperty(`--ol-${side}-width`, `${width}px`);
  store(`ol-barre-${side}-largeur`, width);
};
root.classList.add('ol-sidebars-ready');
for (const side of SIDES) {
  setState(side, stored(`ol-barre-${side}`));
  const width = Number(stored(`ol-barre-${side}-largeur`));
  if (width) root.style.setProperty(`--ol-${side}-width`, `${clampWidth(width)}px`);
}
const isOpen = (bar) => {
  if (narrow.matches) return bar.classList.contains('is-open');
  const { side } = bar.dataset;
  return root.classList.contains(`ol-${side}-open`) || (!root.classList.contains(`ol-${side}-closed`) && !bar.classList.contains('ol-collapsed'));
};
const syncSidebars = () => {
  for (const bar of document.querySelectorAll('.ol-sidebar')) {
    bar.querySelector('.ol-sidebar-toggle').setAttribute('aria-expanded', String(isOpen(bar)));
    const width = Math.round(bar.getBoundingClientRect().width);
    if (!narrow.matches && isOpen(bar)) bar.querySelector('.ol-sidebar-resizer').setAttribute('aria-valuenow', String(width));
  }
};
const closeDrawers = (keep) => {
  for (const bar of document.querySelectorAll('.ol-sidebar.is-open')) if (bar !== keep) bar.classList.remove('is-open');
  syncSidebars();
};
document.addEventListener('DOMContentLoaded', syncSidebars);
narrow.addEventListener('change', () => closeDrawers());
document.addEventListener('click', (e) => {
  const button = e.target.closest?.('.ol-sidebar-toggle');
  if (!button) {
    // En tiroir, un clic ailleurs le referme.
    if (narrow.matches && document.querySelector('.ol-sidebar.is-open')) closeDrawers(e.target.closest?.('.ol-sidebar'));
    return;
  }
  const bar = button.closest('.ol-sidebar');
  if (narrow.matches) {
    bar.classList.toggle('is-open');
    return closeDrawers(bar);
  }
  const state = isOpen(bar) ? 'closed' : 'open';
  setState(bar.dataset.side, state);
  store(`ol-barre-${bar.dataset.side}`, state);
  syncSidebars();
});
document.addEventListener('keydown', (e) => {
  const open = document.querySelector('.ol-sidebar.is-open');
  // Un menu de compte ouvert dans le tiroir se ferme d'abord, seul.
  if (e.key === 'Escape' && open && narrow.matches && !open.querySelector('.ol-account[open]')) {
    closeDrawers();
    open.querySelector('.ol-sidebar-toggle').focus();
    return;
  }
  const handle = e.target.closest?.('.ol-sidebar-resizer');
  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!handle || !step) return;
  e.preventDefault();
  const bar = handle.closest('.ol-sidebar');
  const { side } = bar.dataset;
  setWidth(side, clampWidth(bar.getBoundingClientRect().width + step * (side === 'left' ? 1 : -1) * (e.shiftKey ? 40 : 10)));
  syncSidebars();
});
document.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest?.('.ol-sidebar-resizer');
  if (!handle || e.button !== 0) return;
  e.preventDefault();
  const bar = handle.closest('.ol-sidebar');
  const { side } = bar.dataset;
  const start = { x: e.clientX, width: bar.getBoundingClientRect().width };
  handle.setPointerCapture(e.pointerId);
  const move = (ev) => setWidth(side, clampWidth(start.width + (side === 'left' ? 1 : -1) * (ev.clientX - start.x)));
  handle.addEventListener('pointermove', move);
  handle.addEventListener('lostpointercapture', () => { handle.removeEventListener('pointermove', move); syncSidebars(); }, { once: true });
});
document.addEventListener('dblclick', (e) => {
  const handle = e.target.closest?.('.ol-sidebar-resizer');
  if (!handle) return;
  setWidth(handle.closest('.ol-sidebar').dataset.side, null);
  syncSidebars();
});

document.addEventListener('click', (e) => {
  const button = e.target.closest?.('.ol-menu-toggle');
  if (!button) return;
  const nav = document.getElementById(button.getAttribute('aria-controls'));
  const open = nav?.classList.toggle('is-open') ?? false;
  button.setAttribute('aria-expanded', String(open));
});

// Sous-menus : ouverture au toucher et au clavier; Échap ou un clic ailleurs les referme.
const closeSubmenus = (keep) => {
  // Un accordéon reste comme la personne l'a laissé.
  for (const li of document.querySelectorAll('.ol-menu:not(.ol-menu-accordion) li.is-open')) {
    if (keep && li.contains(keep)) continue;
    li.classList.remove('is-open');
    li.querySelector('.ol-sub-toggle')?.setAttribute('aria-expanded', 'false');
  }
};
// Un sous-menu qui sortirait de l'écran à droite s'ouvre de l'autre côté; un panneau ou des onglets, plus larges, sont seulement décalés.
// Le méga menu suit la largeur de la barre et les volets d'onglets restent dans leur cadre.
const placeSubmenu = (li) => {
  const list = li.querySelector(':scope > ul');
  if (!list || li.classList.contains('ol-mega') || li.parentElement.closest('li.ol-tabs')) return;
  // Dans un menu replié, le sous-menu est empilé : rien à placer.
  if (getComputedStyle(list).position === 'static') return;
  const tabs = li.classList.contains('ol-tabs');
  if (tabs) {
    // Les volets sont superposés : le cadre prend la hauteur du plus long.
    const heights = [...list.querySelectorAll(':scope > li > ul')].map((pane) => {
      const { display } = pane.style;
      pane.style.display = 'flex';
      const height = pane.scrollHeight;
      pane.style.display = display;
      return height;
    });
    list.style.minHeight = `${Math.max(256, ...heights)}px`;
  }
  if (tabs || li.classList.contains('ol-panel')) {
    list.style.marginLeft = '';
    const { left, right } = list.getBoundingClientRect();
    const over = right - document.documentElement.clientWidth + 8;
    if (over > 0 && getComputedStyle(list).position === 'absolute') list.style.marginLeft = `${-Math.min(over, left - 8)}px`;
    return;
  }
  li.classList.remove('ol-flip');
  if (list.getBoundingClientRect().right > document.documentElement.clientWidth) li.classList.add('ol-flip');
};
for (const type of ['pointerover', 'focusin'])
  document.addEventListener(type, (e) => {
    const li = e.target.closest?.('.ol-menu li.has-children');
    if (li) placeSubmenu(li);
  });
document.addEventListener('click', (e) => {
  // « Au clic » et en accordéon, un libellé sans adresse ouvre aussi son sous-menu.
  const toggle = e.target.closest?.('.ol-sub-toggle') ?? e.target.closest?.(':is(.ol-open-click, .ol-menu-accordion) .ol-menu-item > span')?.nextElementSibling;
  closeSubmenus(e.target);
  if (!toggle) return;
  const li = toggle.closest('li');
  // Choisir un onglet ne le referme pas.
  const open = li.classList.toggle('is-open', li.parentElement.closest('li.ol-tabs') ? true : undefined);
  li.classList.toggle('is-closed', !open);
  toggle.setAttribute('aria-expanded', String(open));
  if (open) placeSubmenu(li);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // Dans un panneau ou des onglets, Échap referme tout le sous-menu.
  const active = document.activeElement?.closest('.ol-menu:not(.ol-menu-accordion) li.has-children');
  const li = active?.closest('li.ol-panel, li.ol-tabs') ?? active;
  closeSubmenus();
  if (!li) return;
  // `is-closed` l'emporte sur le survol et le focus, jusqu'à ce que l'un d'eux quitte l'élément.
  li.classList.add('is-closed');
  li.querySelector('a, .ol-sub-toggle')?.focus();
});
for (const type of ['pointerout', 'focusout'])
  document.addEventListener(type, (e) => {
    const li = e.target.closest?.('.ol-menu li.is-closed');
    if (li && !li.contains(e.relatedTarget)) li.classList.remove('is-closed');
  });

// Le menu du compte se referme au clic ailleurs et avec Échap.
document.addEventListener('click', (e) => {
  for (const menu of document.querySelectorAll('.ol-account[open]')) if (!menu.contains(e.target)) menu.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const menu of document.querySelectorAll('.ol-account[open]')) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});

// Le lecteur YouTube ou Vimeo n'est chargé qu'à la demande du visiteur.
document.addEventListener('click', (e) => {
  const link = e.target.closest?.('a[data-embed]');
  if (!link || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  const frame = document.createElement('iframe');
  frame.src = link.dataset.embed;
  frame.title = link.dataset.title;
  frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
  frame.allowFullscreen = true;
  link.replaceWith(frame);
  frame.focus();
});

document.addEventListener('click', async (e) => {
  const button = e.target.closest?.('button[data-copy]');
  if (!button) return;
  const url = button.dataset.copy || location.href;
  try {
    await navigator.clipboard.writeText(url);
    button.nextElementSibling.textContent = say('Lien copié', 'Link copied');
  } catch {
    // Presse-papiers refusé ou site en HTTP : le visiteur copie l'adresse lui-même.
    window.prompt(say('Copiez le lien :', 'Copy the link:'), url);
  }
});

// Comptes à rebours : le serveur affiche les jours restants; ici s'ajoutent les heures et les minutes.
const countdowns = () => {
  for (const el of document.querySelectorAll('[data-countdown]')) {
    const minutes = Math.ceil((Date.parse(el.dataset.countdown) - Date.now()) / 60000);
    if (minutes <= 0) {
      el.textContent = el.dataset.done;
      el.removeAttribute('data-countdown');
      continue;
    }
    const days = Math.floor(minutes / 1440);
    const day = days === 1 ? say('jour', 'day') : say('jours', 'days');
    el.textContent = `${days ? `${days} ${day} ` : ''}${Math.floor(minutes / 60) % 24} h ${minutes % 60} min`;
  }
};
document.addEventListener('DOMContentLoaded', countdowns);
setInterval(countdowns, 15000);

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Les nombres se comparent par leur valeur (« 1 250,5 », « -3 »), le reste comme du texte; les cases vides vont à la fin.
const asNumber = (s) => {
  const t = s.replace(/\s/g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
function compareCells(a, b, direction) {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  const x = asNumber(a), y = asNumber(b);
  return direction * (x !== null && y !== null ? x - y : a.localeCompare(b, document.documentElement.lang, { numeric: true }));
}

function setupTable(root) {
  const rows = [...root.querySelectorAll('tbody tr')];
  const search = root.querySelector('[data-search]');
  const filters = [...root.querySelectorAll('select[data-col]')];
  const pager = root.querySelector('.ol-table-pager');
  const [previous, next] = pager?.querySelectorAll('button') ?? [];
  const size = Number(root.dataset.pageSize) || rows.length;
  let page = 1;
  const show = () => {
    const words = plain(search?.value ?? '').split(/\s+/).filter(Boolean);
    const found = rows.filter((row) => {
      const text = plain([...row.cells].map((c) => c.textContent).join(' '));
      return words.every((w) => text.includes(w)) && filters.every((f) => !f.value || row.cells[f.dataset.col].textContent === f.value);
    });
    const pages = Math.max(1, Math.ceil(found.length / size));
    page = Math.min(page, pages);
    const visible = new Set(found.slice((page - 1) * size, page * size));
    for (const row of rows) row.hidden = !visible.has(row);
    root.querySelector('.ol-table-count').textContent = found.length === 0 ? say('Aucun résultat.', 'No result.') : found.length === 1 ? say('1 résultat', '1 result') : `${found.length} ${say('résultats', 'results')}`;
    if (!pager) return;
    pager.hidden = pages === 1;
    pager.querySelector('span').textContent = `${page} / ${pages}`;
    previous.disabled = page === 1;
    next.disabled = page === pages;
  };
  const restart = () => { page = 1; show(); };
  const headers = root.hasAttribute('data-sortable') ? [...root.querySelectorAll('thead th')] : [];
  const original = [...rows];
  headers.forEach((th, column) => {
    if (!th.textContent) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ol-table-sort';
    button.append(...th.childNodes);
    th.append(button);
    // Croissant, puis décroissant, puis ordre d'origine.
    button.addEventListener('click', () => {
      const current = th.getAttribute('aria-sort');
      const next = current === 'ascending' ? 'descending' : current === 'descending' ? null : 'ascending';
      for (const other of headers) other.removeAttribute('aria-sort');
      if (next) th.setAttribute('aria-sort', next);
      const direction = next === 'ascending' ? 1 : -1;
      rows.splice(0, rows.length, ...original);
      if (next) rows.sort((a, b) => compareCells(a.cells[column].textContent, b.cells[column].textContent, direction));
      root.querySelector('tbody').append(...rows);
      restart();
    });
  });
  search?.addEventListener('input', restart);
  for (const f of filters) f.addEventListener('change', restart);
  previous?.addEventListener('click', () => { page--; show(); });
  next?.addEventListener('click', () => { page++; show(); });
  show();
}
document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.ol-datatable').forEach(setupTable));

// Calendrier de l'Agenda : un mois à la fois, en commençant par le mois en cours.
function setupCalendar(root) {
  const months = [...root.querySelectorAll('.ol-cal-month')];
  const buttons = [...root.querySelectorAll('[data-step]')];
  let current = months.findIndex((month) => month.classList.contains('is-current'));
  const show = (index) => {
    current = Math.min(months.length - 1, Math.max(0, index));
    months.forEach((month, i) => month.classList.toggle('is-current', i === current));
    for (const button of buttons) button.disabled = current + Number(button.dataset.step) < 0 || current + Number(button.dataset.step) >= months.length;
  };
  for (const button of buttons) button.addEventListener('click', () => show(current + Number(button.dataset.step)));
  show(current);
}
document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.ol-cal').forEach(setupCalendar));

// Le défilement repose sur celui du navigateur (glissement au doigt compris); le script ajoute les boutons et l'automatisme.
function setupCarousel(root) {
  const track = root.querySelector('.ol-carousel-track');
  const slides = [...track.children];
  if (slides.length < 2) return;
  const dots = [...root.querySelectorAll('[data-slide]')];
  const play = root.querySelector('.ol-carousel-play');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const delay = Number(root.dataset.autoplay) * 1000;
  // Les visiteurs qui limitent les animations lancent eux-mêmes le défilement.
  let playing = delay > 0 && !still.matches;
  let hovered = false;
  let current = 0;
  let timer, settle;
  const mark = (index) => {
    current = index;
    dots.forEach((dot, i) => (i === index ? dot.setAttribute('aria-current', 'true') : dot.removeAttribute('aria-current')));
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!playing || hovered || document.hidden || root.querySelector(':focus-visible')) return;
    timer = setTimeout(() => go(current + 1), delay);
  };
  const go = (index) => {
    mark((index + slides.length) % slides.length);
    const left = slides[current].getBoundingClientRect().left - track.getBoundingClientRect().left;
    // Position absolue : un défilement relatif (scrollBy) s'arrêterait à la première image traversée (scroll-snap-stop).
    track.scrollTo({ left: track.scrollLeft + left, behavior: still.matches ? 'auto' : 'smooth' });
    schedule();
  };
  const refresh = () => {
    track.setAttribute('aria-live', playing ? 'off' : 'polite');
    if (play) play.textContent = playing ? 'Pause' : say('Lecture', 'Play');
    schedule();
  };
  for (const button of root.querySelectorAll('[data-step]')) button.addEventListener('click', () => go(current + Number(button.dataset.step)));
  dots.forEach((dot, i) => dot.addEventListener('click', () => go(i)));
  play?.addEventListener('click', () => { playing = !playing; refresh(); });
  track.addEventListener('scroll', () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      mark(Math.min(slides.length - 1, Math.round(Math.abs(track.scrollLeft) / track.clientWidth)));
      schedule();
    }, 120);
  });
  root.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hovered = true; schedule(); } });
  root.addEventListener('pointerleave', () => { hovered = false; schedule(); });
  root.addEventListener('focusin', schedule);
  root.addEventListener('focusout', () => setTimeout(schedule));
  document.addEventListener('visibilitychange', schedule);
  refresh();
}
document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.ol-carousel').forEach(setupCarousel));

// Fenêtres de formulaire : le navigateur gère le focus et la touche Échap.
document.addEventListener('click', (e) => {
  const trigger = e.target.closest?.('button[data-modal]');
  if (trigger) trigger.nextElementSibling?.showModal();
  e.target.closest?.('[data-modal-close]')?.closest('dialog').close();
});
// Un clic sur le voile ferme la fenêtre. L'appui doit y avoir commencé : une sélection qui déborde ne ferme rien.
let pressed = null;
const onBackdrop = (e) => {
  if (!e.target.matches?.('dialog.ol-modal')) return false;
  const { left, right, top, bottom } = e.target.getBoundingClientRect();
  return e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
};
document.addEventListener('pointerdown', (e) => { pressed = onBackdrop(e) ? e.target : null; });
document.addEventListener('click', (e) => {
  if (pressed === e.target && onBackdrop(e)) e.target.close();
  pressed = null;
});
// Retour après un envoi classique : la fenêtre s'ouvre sur le message.
document.addEventListener('DOMContentLoaded', () => {
  for (const status of document.querySelectorAll('.ol-modal .ol-form-status[data-state]')) {
    const dialog = status.closest('dialog');
    if (!document.querySelector('dialog.ol-modal[open]')) dialog.showModal();
  }
});

// Images agrandies : on passe de l'une à l'autre dans le même bloc, aux boutons, aux flèches ou en glissant.
function lightbox(links, index) {
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const dialog = make('dialog', { className: 'ol-lightbox' });
  const image = make('img', {});
  const caption = make('p', {});
  const button = (name, text, label, action) => {
    const b = make('button', { type: 'button', className: `ol-lightbox-${name}`, textContent: text, onclick: action });
    b.setAttribute('aria-label', label);
    return b;
  };
  const show = (n) => {
    index = (n + links.length) % links.length;
    const link = links[index];
    const thumb = link.querySelector('img');
    // Les variantes de la vignette, choisies cette fois pour la largeur de l'écran.
    image.removeAttribute('srcset');
    if (thumb.srcset) {
      image.sizes = '100vw';
      image.srcset = thumb.srcset;
    }
    image.src = link.getAttribute('href');
    image.alt = thumb.alt;
    caption.textContent = link.dataset.caption ?? '';
    caption.hidden = !caption.textContent;
  };
  dialog.setAttribute('aria-label', say('Image agrandie', 'Enlarged image'));
  dialog.append(button('close', '×', say('Fermer', 'Close'), () => dialog.close()), image, caption);
  if (links.length > 1) dialog.append(button('prev', '‹', say('Image précédente', 'Previous image'), () => show(index - 1)), button('next', '›', say('Image suivante', 'Next image'), () => show(index + 1)));
  dialog.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) show(index + step);
  });
  let start = null;
  let swiped = false;
  dialog.addEventListener('pointerdown', (e) => {
    start = e.clientX;
    swiped = false;
  });
  dialog.addEventListener('pointerup', (e) => {
    if (start !== null && Math.abs(e.clientX - start) > 50 && links.length > 1) {
      swiped = true;
      show(index + (e.clientX < start ? 1 : -1));
    }
    start = null;
  });
  // Un glissement de la souris sur l'image ne doit pas la faire « emporter » par le navigateur.
  image.draggable = false;
  dialog.addEventListener('click', (e) => { if (e.target === dialog && !swiped) dialog.close(); });
  dialog.addEventListener('close', () => {
    dialog.remove();
    links[index].focus();
  });
  show(index);
  document.body.append(dialog);
  dialog.showModal();
}
document.addEventListener('click', (e) => {
  const link = e.target.closest?.('a.ol-zoom');
  // Ctrl ou Maj : la personne veut l'image dans un autre onglet.
  if (!link || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const links = [...(link.closest('.ol-b') ?? document).querySelectorAll('a.ol-zoom')];
  lightbox(links, links.indexOf(link));
});

// SHA-256, premier mot de l'empreinte. `crypto.subtle` n'existe pas sur un site servi en HTTP.
const primes = [];
for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
const fraction = (x) => ((x % 1) * 2 ** 32) | 0;
const K = primes.map((p) => fraction(Math.cbrt(p)));
const H = primes.slice(0, 8).map((p) => fraction(Math.sqrt(p)));
const rotate = (x, n) => (x >>> n) | (x << (32 - n));
// Le texte est court et en ASCII : un caractère par octet.
function firstWord(text) {
  const words = new Int32Array((((text.length + 8) >> 6) + 1) * 16);
  for (let i = 0; i < text.length; i++) words[i >> 2] |= text.charCodeAt(i) << (24 - (i % 4) * 8);
  words[text.length >> 2] |= 0x80 << (24 - (text.length % 4) * 8);
  words[words.length - 1] = text.length * 8;
  const state = [...H];
  const w = new Int32Array(64);
  for (let block = 0; block < words.length; block += 16) {
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = words[block + i];
      else {
        const x = w[i - 15], y = w[i - 2];
        w[i] = w[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + w[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10));
      }
      const t1 = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => (state[i] = (state[i] + v) | 0));
  }
  return state[0] >>> 0;
}
// Calcul par tranches : la page reste utilisable.
async function solve({ id, bits }) {
  for (let n = 0; ; n++) {
    if (firstWord(`${id}:${n}`) >>> (32 - bits) === 0) return `${id}:${n}`;
    if (n % 2000 === 1999) await new Promise((done) => setTimeout(done));
  }
}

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
  // En quittant la page, le bouton reste désactivé : un second clic enverrait deux fois.
  let leaving = false;
  // Une réponse qui n'est pas du JSON (envoi trop gros, serveur en panne) n'est pas une coupure du réseau.
  const read = async (res) => {
    try {
      return await res.json();
    } catch {
      show('error', res.status === 413
        ? say('Votre envoi est trop volumineux.', 'Your submission is too large.')
        : say(`Le serveur a rencontré un problème (erreur ${res.status}). Réessayez plus tard.`, `The server ran into a problem (error ${res.status}). Try again later.`));
      return null;
    }
  };
  try {
    const data = new URLSearchParams(new FormData(form));
    if (form.dataset.captcha) {
      show('', say('Vérification anti-robot…', 'Anti-robot check…'));
      const challenge = await fetch(form.dataset.captcha, { headers: { accept: 'application/json' } });
      const task = await read(challenge);
      if (!task) return;
      if (!challenge.ok) return show('error', task.error);
      data.set('_captcha', await solve(task));
    }
    const res = await fetch(form.action, { method: 'POST', headers: { accept: 'application/json' }, body: data });
    const body = await read(res);
    if (!body) return;
    if (res.ok) {
      // Un vote change ce que la page montre.
      if (body.reload) {
        leaving = true;
        return location.reload();
      }
      // La commande a sa propre page.
      if (body.redirect) {
        leaving = true;
        return location.assign(body.redirect);
      }
      form.reset();
      show('ok', body.message);
    } else {
      const fields = Object.entries(body.fields ?? {}).map(([name, message]) => {
        const input = form.elements[name];
        const el = input instanceof RadioNodeList ? input[0] : input;
        const label = el?.closest('fieldset')?.querySelector('legend') ?? el?.labels?.[0];
        return `${label?.textContent.replace('*', '').trim() ?? name}${say(' : ', ': ')}${message}`;
      });
      show('error', [body.error, ...fields].join(' '));
    }
  } catch {
    show('error', say("L'envoi a échoué. Vérifiez votre connexion et réessayez.", 'Sending failed. Check your connection and try again.'));
  } finally {
    button.disabled = leaving;
  }
});
// Revenir en arrière rend la page telle quelle : le bouton redevient utilisable.
addEventListener('pageshow', (e) => {
  if (e.persisted) document.querySelectorAll('.ol-form [type=submit]').forEach((b) => (b.disabled = false));
});

// Bloc Onglets : un seul panneau affiché à la fois, au clic, aux flèches du clavier ou par une ancre.
const openTab = (tab) => {
  for (const other of tab.parentElement.children) {
    const selected = other === tab;
    other.setAttribute('aria-selected', String(selected));
    other.tabIndex = selected ? 0 : -1;
    document.getElementById(other.getAttribute('aria-controls'))?.toggleAttribute('data-off', !selected);
  }
  // Ce qui se mesure (carrousel, carte) n'avait pas de taille tant que le panneau était caché.
  window.dispatchEvent(new Event('resize'));
};
document.addEventListener('click', (e) => {
  const tab = e.target.closest?.('.ol-tablist > [role=tab]');
  if (tab) openTab(tab);
});
document.addEventListener('keydown', (e) => {
  const tab = e.target.closest?.('.ol-tablist > [role=tab]');
  if (!tab) return;
  const tabs = [...tab.parentElement.children];
  const i = tabs.indexOf(tab);
  const next = { ArrowLeft: tabs.at(i - 1), ArrowRight: tabs[(i + 1) % tabs.length], Home: tabs[0], End: tabs.at(-1) }[e.key];
  if (!next) return;
  e.preventDefault();
  openTab(next);
  next.focus();
});
// Une ancre (bloc Index, retour d'un formulaire) peut viser le contenu d'un onglet ou d'une section fermés.
const revealAnchor = () => {
  let target = null;
  try { target = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch { /* ancre illisible */ }
  let panel = target?.closest('[role=tabpanel][data-off]');
  const section = target?.closest('details.ol-collapse:not([open])');
  if (!panel && !section) return;
  for (let d = section; d; d = d.parentElement.closest('details.ol-collapse:not([open])')) d.open = true;
  for (; panel; panel = panel.parentElement.closest('[role=tabpanel][data-off]')) openTab(document.getElementById(panel.getAttribute('aria-labelledby')));
  target.scrollIntoView();
};
document.addEventListener('DOMContentLoaded', revealAnchor);
window.addEventListener('hashchange', revealAnchor);
// Cliquer de nouveau le même lien ne change pas l'ancre.
document.addEventListener('click', (e) => {
  if (e.target.closest?.('a[href^="#"]')) setTimeout(revealAnchor);
});
