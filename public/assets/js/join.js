/* ENA Plus: Join the grid. Draws the neighbourhood illustration and sends the
   waitlist form to Netlify Forms. */
(function () {
  "use strict";

  /* ------------------------------------------------ hero illustration */
  var scene = document.querySelector("[data-jg-scene]");
  if (scene) {
    var seed = 7;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var draw = function () {
      var W = scene.clientWidth, H = scene.clientHeight;
      if (!W || !H) return;
      seed = 7;
      var ground = H - 30, sx = W * 0.5, s = "";
      var reach = Math.min(W * 0.42, 430);
      s += '<defs><linearGradient id="jg-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16181b" stop-opacity="0"/><stop offset="1" stop-color="#2a201b"/></linearGradient>' +
        '<radialGradient id="jg-glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#F7941E" stop-opacity=".5"/><stop offset="1" stop-color="#F7941E" stop-opacity="0"/></radialGradient>' +
        '<linearGradient id="jg-panel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2B5C8C"/><stop offset="1" stop-color="#16324F"/></linearGradient></defs>';
      s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#jg-sky)"/>';
      s += '<ellipse cx="' + sx + '" cy="' + (ground - 60) + '" rx="' + Math.min(W * 0.45, 420) + '" ry="' + H * 0.55 + '" fill="url(#jg-glow)"/>';
      var x, w, h;
      for (x = -20; x < W; ) { w = 30 + rnd() * 60; h = 40 + rnd() * 90; s += '<rect x="' + x + '" y="' + (ground - h - 30) + '" width="' + w + '" height="' + (h + 30) + '" fill="#1d2125"/>'; x += w + 4; }
      var blds = [];
      for (x = -10; x < W + 20; ) { w = 70 + rnd() * 70; h = 60 + rnd() * 80; blds.push({ x: x, w: w, h: h }); x += w + 10 + rnd() * 16; }
      var stationTop = ground - 150;
      blds.forEach(function (b) {
        var cx = b.x + b.w / 2, lit = Math.abs(cx - sx) < reach;
        s += '<rect x="' + b.x + '" y="' + (ground - b.h) + '" width="' + b.w + '" height="' + b.h + '" fill="' + (lit ? "#2f3338" : "#212428") + '"/>';
        s += '<rect x="' + b.x + '" y="' + (ground - b.h) + '" width="' + b.w + '" height="4" fill="' + (lit ? "#454a52" : "#2a2e33") + '"/>';
        for (var wy = ground - b.h + 14; wy < ground - 18; wy += 20) for (var wx = b.x + 10; wx < b.x + b.w - 14; wx += 18) {
          var on = lit ? rnd() > 0.15 : rnd() > 0.85;
          s += '<rect x="' + wx + '" y="' + wy + '" width="9" height="11" rx="1.5" fill="' + (on ? "#F7B24A" : "#15181b") + '" opacity="' + (on ? (lit ? 0.95 : 0.4) : 0.8) + '"/>';
        }
        if (lit && Math.abs(cx - sx) > 40) s += '<path class="jg-flow" d="M' + sx + " " + stationTop + " Q " + (sx + cx) / 2 + " " + (ground - 190) + " " + cx + " " + (ground - b.h - 2) + '" fill="none" stroke="#F7941E" stroke-width="1.6" opacity=".7"/>';
      });
      var bw = 150, bh = 150, i;
      s += '<rect x="' + (sx - bw / 2) + '" y="' + (ground - bh) + '" width="' + bw + '" height="' + bh + '" fill="#3a3f46"/>';
      for (var y2 = ground - bh + 18; y2 < ground - 20; y2 += 22) for (var x2 = sx - bw / 2 + 14; x2 < sx + bw / 2 - 16; x2 += 22) s += '<rect x="' + x2 + '" y="' + y2 + '" width="11" height="13" rx="2" fill="#FFC56B"/>';
      for (i = 0; i < 4; i++) {
        var px = sx - 80 + i * 41;
        s += '<g transform="translate(' + px + " " + (ground - bh - 26) + ') skewX(-18)"><rect width="38" height="20" rx="2" fill="url(#jg-panel)" stroke="#5C8CBC" stroke-width=".8"/><line x1="19" y1="0" x2="19" y2="20" stroke="#5C8CBC" stroke-width=".6"/><line x1="0" y1="10" x2="38" y2="10" stroke="#5C8CBC" stroke-width=".6"/></g>' +
          '<line x1="' + (px + 12) + '" y1="' + (ground - bh - 6) + '" x2="' + (px + 12) + '" y2="' + (ground - bh) + '" stroke="#7a7f87" stroke-width="2"/>';
      }
      s += '<rect x="' + (sx + bw / 2 + 8) + '" y="' + (ground - 58) + '" width="34" height="58" rx="4" fill="#1d2125" stroke="#79C08A" stroke-width="1.5"/>';
      for (i = 0; i < 4; i++) s += '<rect x="' + (sx + bw / 2 + 14) + '" y="' + (ground - 50 + i * 12) + '" width="22" height="7" rx="1.5" fill="#79C08A" opacity="' + (1 - i * 0.22) + '"/>';
      var n = W < 640 ? 46 : 84;
      for (i = 0; i < n; i++) {
        var a = rnd() * Math.PI * 2, r = 120 + rnd() * Math.min(W * 0.4, 360);
        var dx = sx + Math.cos(a) * r, dy = ground - 170 + Math.sin(a) * r * 0.32 - 40;
        var rad = 2 + rnd() * 2.4, green = rnd() > 0.8, op = 0.55 + rnd() * 0.45;
        if (dy < 8 || dy > ground - 20) continue;
        s += '<circle cx="' + dx + '" cy="' + dy + '" r="' + rad + '" fill="' + (green ? "#79C08A" : "#F7941E") + '" opacity="' + op + '"/>';
      }
      s += '<rect x="0" y="' + ground + '" width="' + W + '" height="' + (H - ground) + '" fill="#0f1113"/><rect x="0" y="' + ground + '" width="' + W + '" height="2" fill="#2f3338"/>';
      scene.innerHTML = s;
    };
    if ("ResizeObserver" in window) new ResizeObserver(draw).observe(scene); else { draw(); window.addEventListener("resize", draw); }
  }

  /* --------------------------------------------------------- waitlist form */
  var form = document.querySelector("[data-jg-form]");
  if (!form) return;
  var err = form.querySelector("[data-jg-err]");
  var done = document.querySelector("[data-jg-done]");
  var btn = form.querySelector('button[type="submit"]');
  var label = btn.textContent;
  var msg = function (k) { return form.getAttribute("data-msg-" + k) || ""; };
  var fail = function (text, field) {
    err.textContent = text; err.hidden = false;
    form.querySelectorAll("[aria-invalid]").forEach(function (el) { el.removeAttribute("aria-invalid"); });
    if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
  };

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    err.hidden = true;
    var name = form.elements.name, email = form.elements.email, country = form.elements.country, ok = form.elements.consent;
    if (!name.value.trim()) return fail(msg("name"), name);
    if (!email.value.trim()) return fail(msg("email"), email);
    if (!/^\S+@\S+\.\S+$/.test(email.value.trim())) return fail(msg("email-bad"), email);
    if (!country.value) return fail(msg("country"), country);
    if (!ok.checked) return fail(msg("consent"), ok);
    btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.textContent = msg("sending");
    fetch("/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(new FormData(form)).toString(),
    })
      .then(function (res) { if (!res.ok) throw new Error(String(res.status)); })
      .then(function () {
        form.hidden = true;
        done.hidden = false;
        done.setAttribute("tabindex", "-1");
        done.focus();
      })
      .catch(function () {
        btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = label;
        fail(msg("fail"));
      });
  });
})();
