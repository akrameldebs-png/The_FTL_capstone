/* Scroll navigation for the dashboard sections. */
(() => {
  const sections = ['climate', 'results', 'lake', 'scenario', 'weather', 'weather-alerts', 'experimental', 'sources'];
  const nav = document.querySelector('.main-nav');
  if (!nav) return;
  const links = [...nav.querySelectorAll('a')];
  const activate = (id) => links.forEach((link) => {
    const active = link.getAttribute('href') === `#${id}`;
    link.classList.toggle('nav-active', active);
    if (active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
  const sectionAtReadingLine = () => {
    const hashId = location.hash.slice(1);
    if (sections.includes(hashId)) {
      const target = document.getElementById(hashId);
      const anchorOffset = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 80;
      if (target && Math.abs(target.getBoundingClientRect().top - anchorOffset) <= 110) return hashId;
    }
    const marker = Math.min(190, Math.max(110, window.innerHeight * 0.2));
    let active = sections[0];
    for (const id of sections) {
      const section = document.getElementById(id);
      if (section && section.getBoundingClientRect().top <= marker) active = id;
    }
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 8) {
      active = sections[sections.length - 1];
    }
    return active;
  };
  let queued = false;
  const updateFromScroll = () => {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(() => {
      queued = false;
      activate(sectionAtReadingLine());
    });
  };
  links.forEach((link) => link.addEventListener('click', () => {
    activate((link.getAttribute('href') || '#climate').slice(1));
  }));
  window.addEventListener('hashchange', updateFromScroll);
  window.addEventListener('scroll', updateFromScroll, { passive: true });
  window.addEventListener('resize', updateFromScroll);
  updateFromScroll();
})();
