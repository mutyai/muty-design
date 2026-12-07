export function loadingMarkup(logoUrl) {
  return `<div class="studio-boot" role="status" aria-label="Loading Muty Design">
    <img src="${logoUrl}" width="36" height="36" alt="">
    <span>Muty Design</span>
    <div class="studio-boot-track" aria-hidden="true"></div>
  </div>`;
}

export const loadingStyles = `<style>
  .studio-boot { display:grid; min-height:100dvh; place-content:center; justify-items:center; gap:10px;
    background:#faf8f9; color:#30262c; font:600 16px/1.5 system-ui,sans-serif; }
  .studio-boot img { display:block; }
  .studio-boot-track { width:88px; height:3px; margin-top:6px; overflow:hidden; border-radius:99px; background:#efdde5; }
  .studio-boot-track::after { content:""; display:block; width:34px; height:100%; border-radius:inherit;
    background:#cd2858; animation:studio-boot-slide 1s ease-in-out infinite alternate; }
  @keyframes studio-boot-slide { to { transform:translateX(54px); } }
  @media(prefers-reduced-motion:reduce) { .studio-boot-track::after { animation:none; transform:translateX(27px); } }
</style>`;
