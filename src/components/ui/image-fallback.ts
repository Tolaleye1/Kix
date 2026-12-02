document.querySelectorAll<HTMLImageElement>('[data-fallback-image]').forEach(image => {
  const fail = () => {
    image.hidden = true;
    const fallback = image.closest('[data-image-container]')?.querySelector<HTMLElement>('[data-image-fallback]');
    if (fallback) { fallback.hidden = false; fallback.textContent = 'Image unavailable'; }
  };
  image.addEventListener('error', fail);
  if (image.complete && image.naturalWidth === 0) fail();
});
