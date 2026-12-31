function setupTheme() {
  const root = document.documentElement;
  const button = document.querySelector(".theme");
  const sync = () => button.setAttribute("aria-checked", String(root.dataset.theme !== "light"));
  button.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "light" ? "dark" : "light";
    try { localStorage.setItem("theme", root.dataset.theme); } catch {}
    sync();
    document.dispatchEvent(new Event("themechange"));
  });
  sync();
}

/** Marks the link of the section being read. */
function setupNav() {
  const links = [...document.querySelectorAll(".nav a")];
  const sections = links.map((link) => document.getElementById(link.hash.slice(1)));
  const mark = () => {
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    const current = atEnd ? sections.length - 1 : sections.findLastIndex((s) => s.getBoundingClientRect().top <= innerHeight * 0.35);
    links.forEach((link, i) => (i === current ? link.setAttribute("aria-current", "true") : link.removeAttribute("aria-current")));
  };
  addEventListener("scroll", mark, { passive: true });
  mark();
}

/** Moves the light of each panel to the pointer. */
function setupGlow() {
  document.querySelectorAll(".glow").forEach((panel) => {
    panel.addEventListener("pointermove", (event) => {
      const box = panel.getBoundingClientRect();
      panel.style.setProperty("--x", `${event.clientX - box.left}px`);
      panel.style.setProperty("--y", `${event.clientY - box.top}px`);
    });
  });
}

setupTheme();
setupNav();
setupGlow();
setupMap();
