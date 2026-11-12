/* CÚPULA · Ateliê · comportamento mínimo
   Tema (claro / sistema / escuro), barra lateral, gaveta no celular,
   paleta de comandos e micro-interações. Sem bibliotecas.
   (O script do <head> aplica o tema antes da primeira pintura.) */
(() => {
  const raiz = document.documentElement;
  const reduz = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const guardar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const ler = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const fmt = (n) => n.toLocaleString('pt-BR');

  /* ---------- Tema ---------- */
  const botoesTema = $$('[data-tema-escolha]');
  function marcarTema() {
    const atual = raiz.dataset.tema || 'sistema';
    botoesTema.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.temaEscolha === atual)));
  }
  function aplicarTema(escolha) {
    const troca = () => {
      if (escolha === 'sistema') { delete raiz.dataset.tema; guardar('cupula-tema', null); }
      else { raiz.dataset.tema = escolha; guardar('cupula-tema', escolha); }
      marcarTema();
    };
    if (document.startViewTransition && !reduz()) document.startViewTransition(troca);
    else troca();
  }
  botoesTema.forEach((b) => b.addEventListener('click', () => aplicarTema(b.dataset.temaEscolha)));
  marcarTema();

  /* ---------- Barra lateral ---------- */
  const alternarLateral = $('[data-acao="lateral"]');
  function marcarLateral() {
    const recolhida = raiz.dataset.lateral === 'recolhida';
    if (alternarLateral) {
      alternarLateral.setAttribute('aria-expanded', String(!recolhida));
      alternarLateral.setAttribute('aria-label', recolhida ? 'Expandir barra lateral' : 'Recolher barra lateral');
    }
  }
  if (alternarLateral) {
    alternarLateral.addEventListener('click', () => {
      if (raiz.dataset.lateral === 'recolhida') { delete raiz.dataset.lateral; guardar('cupula-lateral', null); }
      else { raiz.dataset.lateral = 'recolhida'; guardar('cupula-lateral', 'recolhida'); }
      marcarLateral();
    });
    marcarLateral();
  }

  /* ---------- Gaveta (celular) ---------- */
  const lateral = $('#lateral');
  let gatilhoGaveta = null;
  function gaveta(abrir) {
    if (abrir) {
      gatilhoGaveta = document.activeElement;
      raiz.dataset.gaveta = 'aberta';
      setTimeout(() => $('.area', lateral)?.focus(), 60);
    } else {
      delete raiz.dataset.gaveta;
      gatilhoGaveta?.focus?.();
    }
    $$('[data-acao="gaveta"]').forEach((b) => b.setAttribute('aria-expanded', String(!!abrir)));
  }
  $$('[data-acao="gaveta"]').forEach((b) => b.addEventListener('click', () => gaveta(true)));
  $$('[data-acao="fechar-gaveta"]').forEach((b) => b.addEventListener('click', () => gaveta(false)));
  matchMedia('(min-width: 761px)').addEventListener('change', (e) => { if (e.matches) delete raiz.dataset.gaveta; });

  /* ---------- Paleta de comandos (Ctrl+K) ---------- */
  const paleta = $('#paleta');
  if (paleta) {
    const campo = $('input', paleta);
    const itens = $$('.paleta__lista a', paleta);
    const grupos = $$('.paleta__grupo', paleta);
    const vazio = $('.paleta__vazio', paleta);
    const filtrar = () => {
      const q = campo.value.trim().toLowerCase();
      let achou = 0;
      itens.forEach((a) => {
        const ok = !q || a.textContent.toLowerCase().includes(q);
        a.hidden = !ok;
        achou += ok;
      });
      grupos.forEach((g) => {
        let el = g.nextElementSibling, algum = false;
        while (el && !el.classList.contains('paleta__grupo')) { if (!el.hidden) algum = true; el = el.nextElementSibling; }
        g.hidden = !algum;
      });
      if (vazio) vazio.hidden = achou > 0;
    };
    const abrir = () => { if (!paleta.open) { campo.value = ''; filtrar(); paleta.showModal(); campo.focus(); } };
    $$('[data-acao="paleta"]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); abrir(); }));
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); paleta.open ? paleta.close() : abrir(); }
    });
    campo.addEventListener('input', filtrar);
    paleta.addEventListener('click', (e) => { if (e.target === paleta) paleta.close(); });
    paleta.addEventListener('keydown', (e) => {
      const vis = itens.filter((a) => !a.hidden);
      const i = vis.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (vis[i + 1] || vis[0])?.focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? campo : vis[i - 1])?.focus(); }
      if (e.key === 'Enter' && document.activeElement === campo) vis[0]?.click();
    });
    $$('[data-tema-comando]', paleta).forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault(); paleta.close();
      const atual = raiz.dataset.tema || (matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro');
      aplicarTema(atual === 'escuro' ? 'claro' : 'escuro');
    }));
  }

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && raiz.dataset.gaveta) gaveta(false); });

  /* ---------- Barra superior ganha linha ao rolar ---------- */
  const rolar = () => { raiz.toggleAttribute('data-rolou', scrollY > 4); };
  addEventListener('scroll', rolar, { passive: true });
  rolar();

  /* ---------- Saudação contextual ---------- */
  const saud = $('[data-saudacao]');
  if (saud) {
    const h = new Date().getHours();
    saud.textContent = (h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite') + ', Dã';
  }

  /* ---------- Captura rápida ---------- */
  const captura = $('#captura');
  if (captura) {
    const campo = $('input', captura);
    const aviso = $('[role="status"]', captura);
    const tipos = $$('.captura__tipos button', captura);
    tipos.forEach((b) => b.addEventListener('click', () => tipos.forEach((o) => o.setAttribute('aria-pressed', String(o === b)))));
    captura.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!campo.value.trim()) { campo.focus(); return; }
      const t = tipos.find((b) => b.getAttribute('aria-pressed') === 'true');
      aviso.textContent = `Guardado em ${t ? t.textContent.toLowerCase() : 'anotações'}.`;
      campo.value = '';
      const btn = $('.btn', captura);
      btn.classList.add('pulo');
      setTimeout(() => btn.classList.remove('pulo'), 700);
    });
    if (location.hash === '#captura') campo.focus();
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); campo.focus(); }
    });
  }

  /* ---------- Água ---------- */
  const agua = $('[data-agua]');
  if (agua) {
    const meta = +agua.dataset.meta;
    let ml = +agua.dataset.ml;
    const barra = $('.trilho', agua), valor = $('.trilho__valor', agua), txt = $('[data-agua-valor]', agua);
    const resto = $('[data-agua-resto]', agua);
    const pintar = (bump) => {
      ml = Math.max(0, Math.min(meta + 1000, ml));
      txt.textContent = fmt(ml);
      valor.style.setProperty('--valor', Math.min(100, (ml / meta) * 100) + '%');
      barra.setAttribute('aria-valuenow', ml);
      resto.textContent = ml >= meta ? 'Meta de hoje batida.' : `Faltam ${fmt(meta - ml)} ml`;
      if (bump) { txt.classList.remove('pulo'); void txt.offsetWidth; txt.classList.add('pulo'); }
    };
    $('[data-agua-mais]', agua).addEventListener('click', () => { ml += 250; pintar(true); });
    $('[data-agua-menos]', agua).addEventListener('click', () => { ml -= 250; pintar(false); });
    pintar(false);
  }

  /* ---------- Contadores de marcados ---------- */
  $$('[data-contador]').forEach((lista) => {
    const alvo = $(lista.dataset.contador);
    const caixas = $$('input[type="checkbox"]', lista);
    const atualizar = () => {
      const n = caixas.filter((c) => c.checked).length;
      alvo.textContent = `${n} de ${caixas.length}`;
      const barra = lista.dataset.barra && $(lista.dataset.barra);
      if (barra) {
        barra.querySelector('.trilho__valor').style.setProperty('--valor', (n / caixas.length) * 100 + '%');
        barra.setAttribute('aria-valuenow', n);
      }
    };
    caixas.forEach((c) => c.addEventListener('change', atualizar));
    atualizar();
  });

  /* ---------- Copiar código ---------- */
  $$('[data-copiar]').forEach((b) => b.addEventListener('click', async () => {
    const alvo = $(b.dataset.copiar);
    const rot = $('span', b);
    try { await navigator.clipboard.writeText(alvo.innerText); rot.textContent = 'Copiado'; }
    catch (e) { rot.textContent = 'Selecione e copie'; }
    setTimeout(() => (rot.textContent = 'Copiar'), 1800);
  }));
})();
