const Captcha = {
  code: "",
  chars: "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
  rand: (a, b) => a + Math.random() * (b - a),
  draw(canvas) {
    const ctx = canvas.getContext("2d"),
      w = canvas.width,
      h = canvas.height,
      r = this.rand;
    this.code = Array.from(
      { length: 5 },
      () => this.chars[Math.floor(Math.random() * this.chars.length)]
    ).join("");
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#f2f6fb";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(27,42,61,${r(0.1, 0.3)})`;
      ctx.fillRect(r(0, w), r(0, h), 2, 2);
    }
    [...this.code].forEach((ch, i) => {
      ctx.save();
      ctx.translate(18 + i * 28, h / 2 + r(-4, 6));
      ctx.rotate(r(-0.35, 0.35));
      ctx.font = `bold ${Math.round(r(24, 30))}px Georgia, serif`;
      ctx.fillStyle = `hsl(${Math.round(r(200, 260))},55%,${Math.round(r(25, 40))}%)`;
      ctx.textBaseline = "middle";
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(62,184,138,${r(0.4, 0.7)})`;
      ctx.lineWidth = r(1, 2);
      ctx.beginPath();
      ctx.moveTo(0, r(0, h));
      ctx.bezierCurveTo(r(0, w), r(0, h), r(0, w), r(0, h), w, r(0, h));
      ctx.stroke();
    }
  },
  check(value) {
    return value.trim().toUpperCase() === this.code;
  }
};

function initLogin() {
  const form = $("loginForm");
  const msg = $("loginMsg");
  const img = $("captchaImg");
  const newCode = () => {
    Captcha.draw(img);
    form.captcha.value = "";
  };
  newCode();
  $("captchaRefresh").addEventListener("click", () => {
    newCode();
    form.captcha.focus();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    msg.textContent = "";
    if (!Captcha.check(form.captcha.value)) {
      msg.textContent = "The captcha code doesn't match. Try the new one.";
      newCode();
      form.captcha.focus();
      return;
    }
    Loader.start("Signing in…");
    try {
      await Auth.login(form.email.value.trim(), form.password.value);

      Loader.text("Opening dashboard…");
      location.replace("index.html");
    } catch (err) {
      Loader.stop();
      msg.textContent = err.message;
      newCode();
    }
  });
}
