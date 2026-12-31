// Small extras for Buwana's pages. Everything needed to log in works without this file.
const root = document.documentElement;
root.classList.add("js");
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : systemDark.matches);

// Light and dark. The server reads the cookie, so the next page starts in the right one.
const themeSwitch = document.querySelector(".theme-switch");
const showTheme = () => themeSwitch.setAttribute("aria-checked", String(isDark()));
themeSwitch.addEventListener("click", () => {
  const theme = isDark() ? "light" : "dark";
  root.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]').content = theme;
  for (const source of document.querySelectorAll("source[data-dark]")) {
    source.media = theme === "dark" ? "all" : "not all";
  }
  const secure = location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: the newer way doesn't work in every browser
  document.cookie = `color_mode=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  showTheme();
});
systemDark.addEventListener("change", showTheme);
showTheme();

// The settings, as on 1.0. A mouse slides the bar out, and it slides back when the mouse leaves. A
// click keeps it out until the next click on the sprocket or anywhere else.
const settings = document.querySelector(".settings");
const sprocket = settings.querySelector(".sprocket");
const gridButtons = settings.querySelectorAll(".controls [aria-controls]");
let kept = false;
let leaving;

function showGrid(button) {
  for (const other of gridButtons) {
    const grid = document.getElementById(other.getAttribute("aria-controls"));
    const wasShown = grid.classList.contains("shown");
    grid.classList.toggle("shown", other === button);
    // Fades out, and keeps its place until the bar has shrunk. Another grid replaces it at once.
    grid.classList.toggle("leaving", wasShown && !button);
    if (wasShown) setTimeout(() => grid.classList.remove("leaving"), 420);
    other.setAttribute("aria-expanded", String(other === button));
  }
  settings.classList.toggle("grown", Boolean(button));
}

function slide(open) {
  clearTimeout(leaving);
  settings.classList.toggle("open", open);
  sprocket.setAttribute("aria-expanded", String(open));
  if (open) return;
  kept = false;
  showGrid();
}

settings.addEventListener("pointerenter", (event) => {
  if (event.pointerType === "mouse") slide(true);
});
settings.addEventListener("pointerleave", (event) => {
  if (event.pointerType !== "mouse" || kept) return;
  leaving = setTimeout(slide, 300, false);
});
sprocket.addEventListener("click", () => {
  const close = kept;
  slide(!close);
  kept = !close;
});
for (const button of gridButtons) {
  button.addEventListener("click", () => {
    kept = true;
    showGrid(button.getAttribute("aria-expanded") === "true" ? undefined : button);
  });
}
document.addEventListener("click", ({ target }) => {
  if (!settings.contains(target)) slide(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !settings.classList.contains("open")) return;
  if (settings.contains(document.activeElement)) sprocket.focus();
  slide(false);
});

// The colour behind the page, which shows when someone pulls the page past its end.
new IntersectionObserver(
  ([entry]) => root.classList.toggle("at-footer", entry.isIntersecting),
  // Some way into the window, so that a footer just below the first screen doesn't count.
  { rootMargin: "0px 0px -10%" },
).observe(document.querySelector("footer"));

// The menu stays open beside the page, so a click elsewhere doesn't close it. Escape does.
const menu = document.querySelector("#menu");
document.addEventListener("keydown", (event) => {
  // A pop-up over the menu closes first, by itself.
  if (event.key !== "Escape" || document.querySelector(".about-app:popover-open")) return;
  if (menu.matches(":popover-open")) menu.hidePopover();
});
menu.addEventListener("toggle", ({ newState }) => {
  const focused = document.activeElement;
  if (newState === "closed" && (focused === document.body || menu.contains(focused))) {
    document.querySelector(".menu-button").focus({ preventScroll: true });
  }
});

for (const button of document.querySelectorAll(".show-password")) {
  const input = button.parentElement.querySelector("input");
  button.hidden = false;
  button.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.textContent = show ? "🙉" : "🙈";
    button.setAttribute("aria-pressed", String(show));
  });
}

// The password is only needed for one of the two ways to log in.
const password = document.querySelector(".ways") && document.querySelector("#password");
if (password) {
  const update = () => {
    password.required = document.querySelector("#way-password").checked;
  };
  for (const way of document.querySelectorAll('[name="way"]'))
    way.addEventListener("change", update);
  update();
}

// Sign-up shows one step after another, as on 1.0. A step stays once it has been shown.
const confirm = document.querySelector("#confirm");
if (confirm) {
  const steps = [...document.querySelectorAll(".unfolds .step")];
  const isDone = (step) =>
    [...step.querySelectorAll("input")].every((input) => input.validity.valid);
  const update = () => {
    const differs = confirm.value !== document.querySelector("#password").value;
    confirm.setCustomValidity(differs ? confirm.dataset.differs : "");
    const [email, first, second, ...last] = steps;
    if (!email) return;
    first.hidden &&= !isDone(email);
    second.hidden &&= first.hidden || !isDone(first);
    for (const step of last) step.hidden &&= second.hidden || !isDone(second);
  };
  for (const step of steps.slice(1)) step.hidden = true;
  confirm.form.addEventListener("input", update);
  // A browser may fill in the form without an input event.
  confirm.form.addEventListener("change", update);
  confirm.form.addEventListener("keydown", (event) => {
    // The Enter key goes to the next step while there are hidden ones, which can't be sent.
    if (event.key !== "Enter" || event.target.tagName !== "INPUT") return;
    if (!steps.some((step) => step.hidden)) return;
    event.preventDefault();
    if (!event.target.reportValidity()) return;
    steps[steps.indexOf(event.target.closest(".step")) + 1]?.querySelector("input")?.focus();
  });
  update();
}

// Draws the code in five boxes. It stays one field, so pasting, autofill and screen readers work.
const code = document.querySelector("#code");
if (code) {
  const boxes = document.createElement("div");
  boxes.className = "boxes";
  boxes.ariaHidden = "true";
  for (let i = 0; i < 5; i++) boxes.append(document.createElement("span"));
  code.before(boxes);
  code.parentElement.classList.add("boxed");
  code.maxLength = 5;
  const draw = () => {
    code.setSelectionRange(code.value.length, code.value.length);
    [...boxes.children].forEach((box, i) => {
      box.textContent = code.value[i] ?? "-";
      box.classList.toggle("filled", i < code.value.length);
      box.classList.toggle("next", i === Math.min(code.value.length, 4));
    });
  };
  code.addEventListener("input", draw);
  code.addEventListener("focus", draw);
  code.addEventListener("paste", (event) => {
    // People often copy spaces along with a code.
    event.preventDefault();
    code.value = event.clipboardData.getData("text").replace(/\s/g, "").slice(0, 5);
    draw();
  });
  draw();
}
