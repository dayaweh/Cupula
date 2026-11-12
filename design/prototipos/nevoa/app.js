/* CÚPULA · Névoa · JS mínimo: tema, lateral, paleta e micro-interações. Sem bibliotecas. */
(() => {
  const raiz = document.documentElement;
  const sistemaEscuro = matchMedia("(prefers-color-scheme: dark)");
  const desktop = matchMedia("(min-width: 50rem)");
  const guardar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* modo privado */ } };
  const ler = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };

  /* ---------- Tema: claro | escuro | sistema ---------- */
  const botoesTema = document.querySelectorAll("[data-tema-opcao]");
  const meta = document.querySelector('meta[name="color-scheme"]');
  function preferencia() {
    const t = ler("cupula-tema");
    return t === "claro" || t === "escuro" ? t : "sistema";
  }
  function aplicarTema(pref, animar) {
    if (animar) {
      raiz.classList.add("trocando-tema");
      setTimeout(() => raiz.classList.remove("trocando-tema"), 500);
    }
    if (pref === "sistema") { delete raiz.dataset.tema; guardar("cupula-tema", null); }
    else { raiz.dataset.tema = pref; guardar("cupula-tema", pref); }
    botoesTema.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.temaOpcao === pref)));
    if (meta) meta.content = pref === "sistema" ? "light dark" : pref === "claro" ? "light" : "dark";
  }
  botoesTema.forEach((b) => b.addEventListener("click", () => aplicarTema(b.dataset.temaOpcao, true)));
  aplicarTema(preferencia(), false);

  /* ---------- Barra lateral: recolher (desktop) e gaveta (celular) ---------- */
  const alternador = document.querySelector("[data-lateral-alternar]");
  const lateral = document.getElementById("lateral");
  const cortina = document.querySelector("[data-gaveta-fechar]");
  function sincronizarLateral() {
    if (!alternador) return;
    const aberta = desktop.matches ? raiz.dataset.lateral !== "recolhida" : raiz.dataset.gaveta === "aberta";
    alternador.setAttribute("aria-expanded", String(aberta));
    alternador.setAttribute("aria-label", aberta ? "Recolher a barra lateral" : "Abrir a barra lateral");
  }
  function fecharGaveta() { delete raiz.dataset.gaveta; sincronizarLateral(); }
  if (alternador) {
    alternador.addEventListener("click", () => {
      if (desktop.matches) {
        if (raiz.dataset.lateral === "recolhida") { delete raiz.dataset.lateral; guardar("cupula-lateral", null); }
        else { raiz.dataset.lateral = "recolhida"; guardar("cupula-lateral", "recolhida"); }
      } else if (raiz.dataset.gaveta === "aberta") fecharGaveta();
      else {
        raiz.dataset.gaveta = "aberta";
        const primeiro = lateral && lateral.querySelector("a, button");
        if (primeiro) setTimeout(() => primeiro.focus(), 60);
      }
      sincronizarLateral();
    });
    desktop.addEventListener("change", () => { fecharGaveta(); });
    sincronizarLateral();
  }
  if (cortina) cortina.addEventListener("click", () => { fecharGaveta(); if (alternador) alternador.focus(); });
  if (lateral) lateral.querySelectorAll(".nav-item, .fixada").forEach((a) => a.addEventListener("click", fecharGaveta));

  /* ---------- Paleta de comandos (Ctrl+K) ---------- */
  const paleta = document.getElementById("paleta");
  if (paleta) {
    const campo = paleta.querySelector("input");
    const itens = [...paleta.querySelectorAll(".paleta-item")];
    const titulos = [...paleta.querySelectorAll(".paleta-titulo")];
    const vazio = paleta.querySelector(".paleta-vazio");
    const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const filtrar = () => {
      const q = norm(campo.value.trim());
      let visiveis = 0;
      itens.forEach((i) => { const ok = !q || norm(i.textContent).includes(q); i.hidden = !ok; if (ok) visiveis++; });
      titulos.forEach((t) => {
        let p = t.nextElementSibling, algum = false;
        while (p && p.classList.contains("paleta-item")) { if (!p.hidden) algum = true; p = p.nextElementSibling; }
        t.hidden = !algum;
      });
      vazio.hidden = visiveis > 0;
    };
    const abrir = () => { fecharGaveta(); if (!paleta.open) paleta.showModal(); campo.value = ""; filtrar(); campo.focus(); };
    document.querySelectorAll("[data-paleta-abrir]").forEach((b) => b.addEventListener("click", abrir));
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); paleta.open ? paleta.close() : abrir(); }
    });
    campo.addEventListener("input", filtrar);
    campo.addEventListener("keydown", (e) => {
      const vis = itens.filter((i) => !i.hidden);
      if (e.key === "Enter" && vis[0]) { e.preventDefault(); vis[0].click(); }
      if (e.key === "ArrowDown" && vis[0]) { e.preventDefault(); vis[0].focus(); }
    });
    paleta.addEventListener("keydown", (e) => {
      const vis = itens.filter((i) => !i.hidden), i = vis.indexOf(document.activeElement);
      if (i < 0) return;
      if (e.key === "ArrowDown") { e.preventDefault(); (vis[i + 1] || vis[0]).focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(i === 0 ? campo.focus() : vis[i - 1].focus()); }
    });
    paleta.addEventListener("click", (e) => { if (e.target === paleta) paleta.close(); });
  }

  /* ---------- Saudação conforme a hora ---------- */
  const hora = document.querySelector("[data-saudacao]");
  if (hora) {
    const h = new Date().getHours();
    hora.textContent = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  }

  /* ---------- Captura rápida ---------- */
  const captura = document.querySelector("[data-captura]");
  if (captura) {
    const tipos = captura.querySelectorAll(".tipo");
    const campo = captura.querySelector("input");
    const aviso = document.getElementById("captura-aviso");
    const destino = { nota: "Anotações", tarefa: "Tarefas de hoje", ideia: "Quadro dos Sonhos" };
    tipos.forEach((t) => t.addEventListener("click", () => {
      tipos.forEach((o) => o.setAttribute("aria-pressed", String(o === t)));
      campo.focus();
    }));
    captura.addEventListener("submit", (e) => {
      e.preventDefault();
      const texto = campo.value.trim();
      if (!texto) { campo.focus(); return; }
      const t = captura.querySelector('.tipo[aria-pressed="true"]');
      aviso.removeAttribute("data-novo");
      void aviso.offsetWidth;
      aviso.textContent = "Guardado em " + destino[t.dataset.tipo] + ": “" + texto + "”";
      aviso.dataset.novo = "";
      campo.value = "";
    });
  }

  /* ---------- Contador de água ---------- */
  document.querySelectorAll("[data-contador]").forEach((c) => {
    const botao = c.querySelector("[data-contador-botao]");
    const saida = c.querySelector("output");
    const barra = c.querySelector(".barra span");
    const passo = Number(c.dataset.passo), meta = Number(c.dataset.meta);
    let atual = Number(c.dataset.atual);
    const fmt = (n) => n.toLocaleString("pt-BR");
    const pintar = () => {
      saida.textContent = fmt(atual);
      barra.style.setProperty("--p", Math.min(100, (atual / meta) * 100) + "%");
      c.querySelector('[role="progressbar"]').setAttribute("aria-valuenow", String(atual));
      if (atual >= meta) { botao.setAttribute("aria-disabled", "true"); botao.textContent = "Meta batida"; }
    };
    botao.addEventListener("click", () => { if (atual < meta) { atual = Math.min(meta, atual + passo); pintar(); } });
    pintar();
  });

  /* ---------- Contagem de itens marcados ---------- */
  document.querySelectorAll("[data-lista]").forEach((l) => {
    const alvo = document.querySelector(l.dataset.lista);
    const caixas = l.querySelectorAll('input[type="checkbox"]');
    const barra = alvo && alvo.parentElement.querySelector(".barra span");
    const atualizar = () => {
      const n = [...caixas].filter((c) => c.checked).length;
      if (alvo) alvo.textContent = n + " de " + caixas.length + " concluídas";
      if (barra) barra.style.setProperty("--p", (n / caixas.length) * 100 + "%");
    };
    caixas.forEach((c) => c.addEventListener("change", atualizar));
    atualizar();
  });

  /* ---------- Árvore de páginas ---------- */
  document.querySelectorAll(".arvore-abre").forEach((b) => b.addEventListener("click", () => {
    const li = b.closest("li");
    const fechado = li.toggleAttribute("data-fechado");
    b.setAttribute("aria-expanded", String(!fechado));
  }));

  /* ---------- Favoritar e copiar ---------- */
  document.querySelectorAll("[data-favoritar]").forEach((b) => b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", on ? "Remover dos favoritos" : "Adicionar aos favoritos");
  }));
  document.querySelectorAll("[data-copiar]").forEach((b) => b.addEventListener("click", () => {
    const code = document.querySelector(b.dataset.copiar);
    if (navigator.clipboard && code) navigator.clipboard.writeText(code.textContent).catch(() => {});
    const rot = b.querySelector(".sr"), antes = rot.textContent;
    rot.textContent = "Código copiado";
    setTimeout(() => { rot.textContent = antes; }, 1800);
  }));
})();
