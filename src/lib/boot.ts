// Let the startup animation in index.html finish, then fade it out once the app is ready.
const bootStart = performance.now();

export function hideBoot() {
  const el = document.getElementById("boot");
  if (!el || el.classList.contains("out")) return;
  const wait = Math.max(0, 1150 - (performance.now() - bootStart));
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 500);
  }, wait);
}
