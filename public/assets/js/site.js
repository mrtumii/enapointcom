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

/* Motion: panels settle as they arrive, content rises in once, the example meter counts up.
   Nothing here runs for visitors who ask for reduced motion. */
(function () {
  "use strict";
  if (!("IntersectionObserver" in window)) return;
  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var panels = document.querySelectorAll(".panel");
  var seen = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) { e.target.classList.add("seen"); seen.unobserve(e.target); }
    });
  }, { threshold: 0.25 });
  panels.forEach(function (p) { seen.observe(p); });
  if (calm) return;

  var targets = document.querySelectorAll(".section .head, .section .head-row, .row, .cols > *, .steps > li, .offices > *, .faq, .band, .origin, .section .card");
  var reveal = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) { e.target.classList.add("in"); reveal.unobserve(e.target); }
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  Array.prototype.forEach.call(targets, function (el) {
    if (el.getBoundingClientRect().top < window.innerHeight) return; // already on screen
    var siblings = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
    el.style.setProperty("--d", Math.min(siblings, 4) * 0.07 + "s");
    el.classList.add("rv");
    reveal.observe(el);
  });

  var counter = document.querySelector("[data-count]");
  if (counter) {
    var end = Number(counter.getAttribute("data-count"));
    var count = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      count.disconnect();
      var t0 = performance.now();
      (function tick(now) {
        var k = Math.min(1, (now - t0) / 1400);
        var eased = 1 - Math.pow(1 - k, 3);
        counter.textContent = (end * eased).toFixed(1);
        if (k < 1) requestAnimationFrame(tick);
      })(t0);
    }, { threshold: 0.6 });
    count.observe(counter);
  }
})();
