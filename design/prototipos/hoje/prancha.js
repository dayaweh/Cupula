const modelo = document.querySelector('[data-modelo]');

if (modelo) {
  const original = modelo.querySelector('.tela');
  const clones = document.querySelectorAll('[data-clone]');

  for (const alvo of clones) {
    const palco = alvo.querySelector('.palco');
    if (!original || !palco) continue;

    const copia = original.cloneNode(true);
    const tema = alvo.dataset.tema ?? 'claro';
    const sufixo = `-${alvo.dataset.clone}`;

    for (const campo of copia.querySelectorAll('[name]')) {
      campo.name = `${campo.name}-${alvo.dataset.clone}`;
    }

    const mapa = new Map();
    for (const elemento of copia.querySelectorAll('[id]')) {
      const novo = `${elemento.id}${sufixo}`;
      mapa.set(elemento.id, novo);
      elemento.id = novo;
    }

    const reescrever = (valor) =>
      valor.replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${mapa.get(id) ?? id})`);

    for (const elemento of copia.querySelectorAll('[filter], [clip-path], [mask]')) {
      for (const atributo of ['filter', 'clip-path', 'mask']) {
        if (elemento.hasAttribute(atributo)) {
          elemento.setAttribute(atributo, reescrever(elemento.getAttribute(atributo)));
        }
      }
    }

    copia.dataset.tema = tema;
    for (const botao of copia.querySelectorAll('[data-tema-escolha]')) {
      botao.setAttribute('aria-pressed', String(botao.dataset.temaEscolha === tema));
    }

    if (alvo.hasAttribute('data-compacto')) {
      copia.classList.add('tela--compacta');
      for (const painel of copia.querySelectorAll('.dia-painel')) {
        painel.classList.add('dia-painel--recolhido');
      }
    }

    palco.append(copia);
  }
}
