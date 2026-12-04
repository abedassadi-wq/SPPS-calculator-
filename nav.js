/* UI navigation: step chips, collapsible cards, scroll-spy and back-to-top.
 * Purely presentational — it reorganises the DOM but changes no field IDs. */
(function () {
  'use strict';
  const STORE = 'spps.collapsed.v1';
  let collapsed = {};
  try { collapsed = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { collapsed = {}; }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(collapsed)); } catch (e) {} };

  // Short chip labels, keyed by step number.
  const SHORT = { 1: 'Project', 2: 'Inputs', 3: 'Scale', 4: 'Mass balance', 5: 'Coupling', 6: 'C&D', 7: 'Cyclization', 8: 'Purification', 9: 'Materials' };

  const nav = document.getElementById('stepnav');
  const sections = [].slice.call(document.querySelectorAll('main.wrap > section.card'));
  const chipById = {};

  sections.forEach((sec, i) => {
    const h2 = sec.querySelector('h2');
    if (!h2) return;
    const id = 'step-' + (i + 1);
    sec.id = id;
    const m = h2.textContent.match(/^\s*(\d+)\.\s*(.*)$/);
    const num = m ? m[1] : String(i + 1);
    const title = (m ? m[2] : h2.textContent).trim();

    // Wrap everything after the heading into a collapsible body.
    const body = document.createElement('div');
    body.className = 'card-body';
    while (h2.nextSibling) body.appendChild(h2.nextSibling);
    sec.appendChild(body);

    // Rebuild the heading as a toggle with a number badge and chevron.
    h2.classList.add('card-head');
    h2.textContent = '';
    const badge = document.createElement('span'); badge.className = 'step-badge'; badge.textContent = num;
    const label = document.createElement('span'); label.className = 'step-title'; label.textContent = title;
    const chev = document.createElement('span'); chev.className = 'chev'; chev.setAttribute('aria-hidden', 'true');
    h2.append(badge, label, chev);
    h2.setAttribute('role', 'button');
    h2.tabIndex = 0;

    function setCollapsed(c) {
      sec.classList.toggle('collapsed', c);
      h2.setAttribute('aria-expanded', String(!c));
      collapsed[id] = c; save();
    }
    setCollapsed(!!collapsed[id]);
    h2.addEventListener('click', () => setCollapsed(!sec.classList.contains('collapsed')));
    h2.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCollapsed(!sec.classList.contains('collapsed')); }
    });

    if (nav) {
      const chip = document.createElement('a');
      chip.href = '#' + id;
      chip.className = 'chip';
      chip.innerHTML = '<b>' + num + '</b> ' + (SHORT[num] || title);
      chip.addEventListener('click', e => {
        e.preventDefault();
        setCollapsed(false);
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      nav.appendChild(chip);
      chipById[id] = chip;
    }
  });

  // Collapse / expand all.
  const toggleAll = document.getElementById('toggleAll');
  if (toggleAll) {
    toggleAll.addEventListener('click', () => {
      const anyOpen = sections.some(s => !s.classList.contains('collapsed'));
      sections.forEach(s => {
        const h = s.querySelector('h2');
        s.classList.toggle('collapsed', anyOpen);
        if (h) h.setAttribute('aria-expanded', String(!anyOpen));
        collapsed[s.id] = anyOpen;
      });
      save();
    });
  }

  // Scroll-spy: mark the chip of the section nearest the top as active.
  let lastActiveId = null;
  function spy() {
    const barH = (document.querySelector('.appbar') || {}).offsetHeight || 56;
    let activeId = sections.length ? sections[0].id : null;
    for (const s of sections) {
      if (s.getBoundingClientRect().top - barH - 8 <= 0) activeId = s.id; else break;
    }
    if (activeId === lastActiveId) return;   // only act when the active step actually changes
    lastActiveId = activeId;
    Object.keys(chipById).forEach(id => chipById[id].classList.toggle('active', id === activeId));
    // Centre the active chip within the nav by scrolling the nav ONLY (never the window).
    const c = activeId && chipById[activeId];
    if (c && nav && nav.scrollWidth > nav.clientWidth) {
      const target = c.offsetLeft - (nav.clientWidth - c.offsetWidth) / 2;
      nav.scrollLeft = Math.max(0, target);
    }
  }
  let ticking = false;
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { spy(); ticking = false; }); } };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  spy();

  // Back-to-top button.
  const toTop = document.getElementById('toTop');
  if (toTop) {
    const updateTop = () => toTop.classList.toggle('show', window.scrollY > 400);
    window.addEventListener('scroll', updateTop, { passive: true });
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    updateTop();
  }
})();
