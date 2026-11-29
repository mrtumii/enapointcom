/* ENA Plus: page chrome. Header state on scroll, and the home-page energy line. */
(function () {
  "use strict";

  var header = document.querySelector(".site-header");
  function onScroll() {
    if (header) header.classList.toggle("scrolled", window.scrollY > 8);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // Energy line: fills with each panel the visitor reaches, from sun to station.
  var line = document.querySelector("[data-energy-line]");
  var panels = Array.prototype.slice.call(document.querySelectorAll("[data-stage]"));
  if (!line || !panels.length) return;
  var items = Array.prototype.slice.call(line.querySelectorAll("li"));
  var list = line.querySelector("ol");
  var ticking = false;

  function update() {
    ticking = false;
    var mid = window.innerHeight * 0.55;
    var current = 0;
    var progress = 0;
    panels.forEach(function (p, i) {
      var r = p.getBoundingClientRect();
      if (r.top <= mid) {
        current = i;
        progress = i + Math.min(1, Math.max(0, (mid - r.top) / Math.max(r.height, 1)));
      }
    });
    var fill = progress / panels.length;
    list.style.setProperty("--fill", String(Math.min(1, Math.max(0, fill))));
    items.forEach(function (li, i) {
      li.classList.toggle("on", i === current);
      li.classList.toggle("done", i < current);
    });
    line.classList.toggle("on-light", panels[current].classList.contains("light"));
    var past = panels[panels.length - 1].getBoundingClientRect().bottom < window.innerHeight * 0.4;
    line.style.opacity = past ? "0" : "1";
  }
  function request() {
    if (!ticking) { ticking = true; window.requestAnimationFrame(update); }
  }
  window.addEventListener("scroll", request, { passive: true });
  window.addEventListener("resize", request);
  line.style.transition = "opacity .3s";
  update();
})();
