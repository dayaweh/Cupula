const CHAVE_TEMA = 'cupula-ia-tema';

function aplicarTema(tema) {
  const raiz = document.documentElement;
  if (tema === 'claro' || tema === 'escuro') {
    raiz.dataset.tema = tema;
  } else {
    delete raiz.dataset.tema;
  }
  document.querySelectorAll('[data-tema-escolha]').forEach((botao) => {
    botao.setAttribute('aria-pressed', String(botao.dataset.temaEscolha === tema));
  });
}

function iniciarTema() {
  let tema = null;
  try {
    tema = localStorage.getItem(CHAVE_TEMA);
  } catch {
    tema = null;
  }
  aplicarTema(tema ?? 'sistema');
  document.querySelectorAll('[data-tema-escolha]').forEach((botao) => {
    botao.addEventListener('click', () => {
      const escolha = botao.dataset.temaEscolha ?? 'sistema';
      try {
        if (escolha === 'sistema') {
          localStorage.removeItem(CHAVE_TEMA);
        } else {
          localStorage.setItem(CHAVE_TEMA, escolha);
        }
      } catch {
        void 0;
      }
      aplicarTema(escolha);
    });
  });
}

const dialogo = document.querySelector('#dialogo-senha');
const alvoDialogo = document.querySelector('#dialogo-alvo');
let alvoPendente = null;

function atualizarGeral() {
  const geral = document.querySelector('#chave-geral');
  if (geral === null) return;
  const ligada = geral.getAttribute('aria-checked') === 'true';
  const estado = document.querySelector('#estado-geral');
  if (estado !== null) {
    estado.textContent = ligada ? 'Ligada' : 'Desligada';
    estado.classList.toggle('pilula--ligada', ligada);
    estado.classList.toggle('pilula--desligada', !ligada);
  }
  document.querySelectorAll('.modulos').forEach((lista) => {
    lista.dataset.ligada = String(ligada);
  });
  document.querySelectorAll('[data-modulo]').forEach((chave) => {
    if (!ligada) {
      chave.disabled = true;
    } else {
      chave.disabled = false;
    }
  });
  const clientes = document.querySelector('#clientes');
  if (clientes !== null) {
    clientes.dataset.ligada = String(ligada);
  }
}

function abrirDialogo(alvo, descricao) {
  alvoPendente = alvo;
  if (alvoDialogo !== null) alvoDialogo.textContent = descricao;
  if (dialogo !== null && typeof dialogo.showModal === 'function') {
    dialogo.showModal();
    const campo = dialogo.querySelector('input[type="password"]');
    if (campo !== null) campo.focus();
  } else {
    alvo.setAttribute('aria-checked', 'true');
    atualizarGeral();
  }
}

function iniciarChaves() {
  document.querySelectorAll('.chave').forEach((chave) => {
    chave.addEventListener('click', () => {
      const ligada = chave.getAttribute('aria-checked') === 'true';
      if (ligada) {
        chave.setAttribute('aria-checked', 'false');
        atualizarGeral();
        return;
      }
      if (chave.dataset.senha === undefined) {
        chave.setAttribute('aria-checked', 'true');
        atualizarGeral();
        return;
      }
      const nome = chave.dataset.nome ?? 'este módulo';
      abrirDialogo(chave, `Para ligar ${nome}, confirme sua senha mestra.`);
    });
  });
  if (dialogo !== null) {
    dialogo.addEventListener('close', () => {
      if (dialogo.returnValue !== 'confirmar' || alvoPendente === null) return;
      alvoPendente.setAttribute('aria-checked', 'true');
      alvoPendente = null;
      atualizarGeral();
    });
  }
  atualizarGeral();
}

function iniciarAbas() {
  document.querySelectorAll('[role="tablist"]').forEach((lista) => {
    const abas = [...lista.querySelectorAll('[role="tab"]')];
    abas.forEach((aba, indice) => {
      aba.addEventListener('click', () => mostrarAba(abas, indice));
      aba.addEventListener('keydown', (evento) => {
        let novo = null;
        if (evento.key === 'ArrowRight') novo = (indice + 1) % abas.length;
        if (evento.key === 'ArrowLeft') novo = (indice - 1 + abas.length) % abas.length;
        if (evento.key === 'Home') novo = 0;
        if (evento.key === 'End') novo = abas.length - 1;
        if (novo === null) return;
        evento.preventDefault();
        mostrarAba(abas, novo);
        abas[novo].focus();
      });
    });
  });
}

function mostrarAba(abas, indice) {
  abas.forEach((aba, posicao) => {
    const ativa = posicao === indice;
    aba.setAttribute('aria-selected', String(ativa));
    aba.tabIndex = ativa ? 0 : -1;
    const painel = document.getElementById(aba.getAttribute('aria-controls') ?? '');
    if (painel !== null) painel.hidden = !ativa;
  });
}

function iniciarFiltros() {
  const cliente = document.querySelector('#filtro-cliente');
  const tipo = document.querySelector('#filtro-tipo');
  if (cliente === null || tipo === null) return;
  const contagem = document.querySelector('#contagem-filtro');
  const limpar = document.querySelector('#limpar-filtros');
  const registros = [...document.querySelectorAll('.registro')];
  const aplicar = () => {
    let visiveis = 0;
    registros.forEach((registro) => {
      const combinaCliente =
        cliente.value === 'todos' || registro.dataset.cliente === cliente.value;
      const combinaTipo = tipo.value === 'todos' || registro.dataset.tipo === tipo.value;
      const visivel = combinaCliente && combinaTipo;
      registro.hidden = !visivel;
      if (visivel) visiveis += 1;
    });
    document.querySelectorAll('.dia').forEach((dia) => {
      const algum = [...dia.querySelectorAll('.registro')].some((registro) => !registro.hidden);
      dia.hidden = !algum;
    });
    if (contagem !== null) {
      contagem.textContent = visiveis === 1 ? '1 registro' : `${visiveis} registros`;
    }
  };
  cliente.addEventListener('change', aplicar);
  tipo.addEventListener('change', aplicar);
  if (limpar !== null) {
    limpar.addEventListener('click', () => {
      cliente.value = 'todos';
      tipo.value = 'todos';
      aplicar();
    });
  }
}

function iniciarCopiar() {
  document.querySelectorAll('.btn-copiar').forEach((botao) => {
    botao.addEventListener('click', async () => {
      const alvo = document.querySelector(botao.dataset.copiar ?? '');
      if (alvo === null) return;
      const texto = alvo.textContent ?? '';
      let copiou = false;
      try {
        await navigator.clipboard.writeText(texto);
        copiou = true;
      } catch {
        const area = document.createElement('textarea');
        area.value = texto;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.append(area);
        area.select();
        copiou = document.execCommand('copy');
        area.remove();
      }
      const rotulo = botao.textContent;
      botao.textContent = copiou ? 'Copiado' : 'Selecione e copie';
      setTimeout(() => {
        botao.textContent = rotulo;
      }, 1800);
    });
  });
}

function iniciarConectar() {
  document.querySelectorAll('[data-abrir-conectar]').forEach((botao) => {
    botao.addEventListener('click', () => {
      const painel = document.querySelector('#conectar');
      if (painel === null) return;
      painel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const campo = painel.querySelector('input[type="text"]');
      if (campo !== null) setTimeout(() => campo.focus(), 320);
    });
  });
}

function iniciarNavConfig() {
  const nav = document.querySelector('.config-nav');
  if (nav === null) return;
  const atual = nav.querySelector('[aria-current="page"]');
  if (atual === null || nav.scrollWidth <= nav.clientWidth) return;
  atual.scrollIntoView({ block: 'nearest', inline: 'center' });
}

iniciarTema();
iniciarChaves();
iniciarAbas();
iniciarFiltros();
iniciarCopiar();
iniciarConectar();
iniciarNavConfig();
