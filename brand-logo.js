(() => {
  'use strict';

  const STORAGE_KEY = 'hh_brand_shark';
  const SHARK_LOGOS = [
    { id: '01', src: './assets/sharks/shark-01.png', width: 195, height: 81 },
    { id: '02', src: './assets/sharks/shark-02.png', width: 193, height: 90 },
    { id: '03', src: './assets/sharks/shark-03.png', width: 186, height: 84 },
    { id: '04', src: './assets/sharks/shark-04.png', width: 138, height: 134 },
    { id: '09', src: './assets/sharks/shark-09.png', width: 152, height: 130 },
    { id: '10', src: './assets/sharks/shark-10.png', width: 194, height: 80 },
  ];

  const img = document.getElementById('brand-mark');
  if (!img) return;

  let lastId = null;
  try {
    // sessionStorage may throw SecurityError in restricted browsing contexts.
    lastId = window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    lastId = null;
  }

  const hasLast = SHARK_LOGOS.some((logo) => logo.id === lastId);
  const candidates = hasLast ? SHARK_LOGOS.filter((logo) => logo.id !== lastId) : SHARK_LOGOS;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];

  try {
    window.sessionStorage.setItem(STORAGE_KEY, chosen.id);
  } catch {
    // Ignore storage write failures when sessionStorage is unavailable.
  }

  img.src = chosen.src;
  img.width = chosen.width;
  img.height = chosen.height;
  img.dataset.sharkId = chosen.id;
  img.hidden = false;
})();
