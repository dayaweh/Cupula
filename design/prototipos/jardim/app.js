/* Cúpula · protótipo "Jardim de Inverno"
   JS mínimo, sem bibliotecas: tema, barra lateral, atmosfera e micro-interações. */
(function () {
  "use strict";
  var raiz = document.documentElement;
  var guardar = function (chave, valor) { try { localStorage.setItem(chave, valor); } catch (e) {} };
  var celular = window.matchMedia("(max-width: 900px)");

  /* ---------- Tema: claro, escuro ou seguir o sistema ---------- */
  var pref = raiz.dataset.temaPref || "sistema";
  document.querySelectorAll('input[name="tema"]').forEach(function (radio) {
    radio.checked = radio.value === pref;
    radio.addEventListener("change", function () {
      if (!radio.checked) return;
      raiz.classList.add("tema-mudando");
      raiz.dataset.temaPref = radio.value;
      if (radio.value === "sistema") delete raiz.dataset.tema; else raiz.dataset.tema = radio.value;
      guardar("cupula:tema", radio.value);
      window.setTimeout(function () { raiz.classList.remove("tema-mudando"); }, 480);
    });
  });

  /* ---------- Barra lateral: recolher (desktop) ou gaveta (celular) ---------- */
  var alternar = document.getElementById("alternar-lateral");
  var lateral = document.getElementById("lateral");
  function sincronizar() {
    var aberta = celular.matches ? raiz.dataset.gaveta === "aberta" : raiz.dataset.lateral !== "recolhida";
    alternar.setAttribute("aria-expanded", String(aberta));
  }
  function fecharGaveta(devolverFoco) {
    if (raiz.dataset.gaveta !== "aberta") return;
    delete raiz.dataset.gaveta;
    sincronizar();
    if (devolverFoco) alternar.focus();
  }
  alternar.addEventListener("click", function () {
    if (celular.matches) {
      if (raiz.dataset.gaveta === "aberta") { fecharGaveta(true); return; }
      raiz.dataset.gaveta = "aberta";
      var primeiro = lateral.querySelector("a, button");
      if (primeiro) primeiro.focus();
    } else if (raiz.dataset.lateral === "recolhida") {
      delete raiz.dataset.lateral; guardar("cupula:lateral", "");
    } else {
      raiz.dataset.lateral = "recolhida"; guardar("cupula:lateral", "recolhida");
    }
    sincronizar();
  });
  document.querySelectorAll("[data-fechar-gaveta]").forEach(function (el) {
    el.addEventListener("click", function () { fecharGaveta(true); });
  });
  celular.addEventListener("change", function () { delete raiz.dataset.gaveta; sincronizar(); });
  sincronizar();

  /* ---------- Topo ganha fundo quando a página rola ---------- */
  var aoRolar = function () { raiz.classList.toggle("rolou", window.scrollY > 12); };
  window.addEventListener("scroll", aoRolar, { passive: true });
  aoRolar();

  /* ---------- Atmosfera: prévia ao passar/focar, fixa ao clicar nas amostras ---------- */
  var fixa = null;
  function previa(area) { if (area) raiz.dataset.previa = area; else delete raiz.dataset.previa; }
  document.querySelectorAll("[data-atmosfera]").forEach(function (el) {
    var area = el.dataset.atmosfera;
    el.addEventListener("pointerenter", function (ev) { if (ev.pointerType !== "touch") previa(area); });
    el.addEventListener("pointerleave", function () { previa(fixa); });
    el.addEventListener("focus", function () { previa(area); });
    el.addEventListener("blur", function () { previa(fixa); });
  });
  var amostras = document.querySelectorAll("[data-fixar-atmosfera]");
  amostras.forEach(function (botao) {
    var area = botao.dataset.fixarAtmosfera;
    botao.addEventListener("pointerenter", function (ev) { if (ev.pointerType !== "touch") previa(area); });
    botao.addEventListener("pointerleave", function () { previa(fixa); });
    botao.addEventListener("click", function () {
      fixa = fixa === area ? null : area;
      amostras.forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.fixarAtmosfera === fixa)); });
      previa(fixa);
    });
  });

  /* ---------- Links de demonstração sem destino ---------- */
  document.addEventListener("click", function (ev) {
    var a = ev.target.closest && ev.target.closest('a[href="#"]');
    if (a) ev.preventDefault();
  });

  /* ---------- Paleta de comandos (Ctrl K) ---------- */
  var paleta = document.getElementById("paleta");
  if (paleta && paleta.showModal) {
    var campo = document.getElementById("paleta-campo");
    var itens = paleta.querySelectorAll("#paleta-lista li");
    var vazio = document.getElementById("paleta-vazio");
    var abrir = function () {
      if (paleta.open) return;
      fecharGaveta(false);
      campo.value = ""; filtrar();
      paleta.showModal(); campo.focus();
    };
    var filtrar = function () {
      var termo = campo.value.trim().toLocaleLowerCase("pt-BR"), visiveis = 0;
      itens.forEach(function (li) {
        var mostra = li.textContent.toLocaleLowerCase("pt-BR").indexOf(termo) !== -1;
        li.hidden = !mostra; if (mostra) visiveis++;
      });
      vazio.hidden = visiveis > 0;
    };
    campo.addEventListener("input", filtrar);
    campo.addEventListener("keydown", function (ev) {
      if (ev.key !== "ArrowDown" && ev.key !== "Enter") return;
      var alvo = paleta.querySelector("#paleta-lista li:not([hidden]) a");
      if (!alvo) return;
      ev.preventDefault();
      if (ev.key === "Enter") alvo.click(); else alvo.focus();
    });
    paleta.addEventListener("keydown", function (ev) {
      if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      var links = Array.prototype.slice.call(paleta.querySelectorAll("#paleta-lista li:not([hidden]) a"));
      var i = links.indexOf(document.activeElement);
      if (i === -1) return;
      ev.preventDefault();
      var prox = links[i + (ev.key === "ArrowDown" ? 1 : -1)];
      if (prox) prox.focus(); else if (ev.key === "ArrowUp") campo.focus();
    });
    paleta.addEventListener("click", function (ev) { if (ev.target === paleta) paleta.close(); });
    document.querySelectorAll("[data-abrir-paleta]").forEach(function (b) { b.addEventListener("click", abrir); });
    document.addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); abrir(); }
    });
  }
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") fecharGaveta(true); });

  /* ---------- Captura rápida ---------- */
  var captura = document.getElementById("captura");
  if (captura) {
    var aviso = document.getElementById("captura-aviso");
    captura.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var entrada = captura.elements.captura, texto = entrada.value.trim();
      if (!texto) { entrada.focus(); return; }
      aviso.textContent = "Guardado na Caixa de entrada: “" + (texto.length > 48 ? texto.slice(0, 48) + "…" : texto) + "”";
      aviso.classList.remove("guardou"); void aviso.offsetWidth; aviso.classList.add("guardou");
      entrada.value = "";
    });
  }

  /* ---------- Tarefas: contador ---------- */
  var conta = document.getElementById("tarefas-conta");
  var tarefas = document.querySelectorAll("[data-tarefa]");
  if (conta && tarefas.length) {
    var contar = function () {
      var feitas = 0; tarefas.forEach(function (t) { if (t.checked) feitas++; });
      conta.textContent = feitas + " de " + tarefas.length;
    };
    tarefas.forEach(function (t) { t.addEventListener("change", contar); });
    contar();
  }

  /* ---------- Água: +250 ml ---------- */
  var mais = document.getElementById("agua-mais");
  if (mais) {
    var copos = document.getElementById("agua-copos"), valor = document.getElementById("agua-valor");
    var ml = 1250, meta = 2000;
    mais.addEventListener("click", function () {
      if (ml >= meta) return;
      ml += 250;
      var copo = copos.children[ml / 250 - 1];
      copo.classList.add("cheio", "pulo");
      var texto = ml.toLocaleString("pt-BR");
      valor.textContent = texto;
      copos.setAttribute("aria-valuenow", String(ml));
      copos.setAttribute("aria-valuetext", texto + " de 2.000 ml");
      if (ml >= meta) { mais.disabled = true; mais.querySelector("span").textContent = "Meta do dia batida"; mais.querySelector("svg").style.display = "none"; }
    });
  }

  /* ---------- Árvore de páginas ---------- */
  document.querySelectorAll(".arvore__seta").forEach(function (seta) {
    seta.addEventListener("click", function () {
      var aberto = seta.getAttribute("aria-expanded") === "true";
      seta.setAttribute("aria-expanded", String(!aberto));
      var grupo = document.getElementById(seta.getAttribute("aria-controls"));
      if (grupo) grupo.hidden = aberto;
    });
  });

  /* ---------- Copiar bloco de código ---------- */
  document.querySelectorAll("[data-copiar]").forEach(function (botao) {
    botao.addEventListener("click", function () {
      var alvo = document.getElementById(botao.dataset.copiar), rotulo = botao.querySelector("span");
      var feito = function () { rotulo.textContent = "Copiado"; window.setTimeout(function () { rotulo.textContent = "Copiar"; }, 1600); };
      if (navigator.clipboard && alvo) navigator.clipboard.writeText(alvo.textContent).then(feito, feito); else feito();
    });
  });
})();
