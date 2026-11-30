export interface BuiltInQuote {
  readonly text: string;
  readonly author: string;
  readonly source: string;
}

export const BUILT_IN_QUOTES: readonly BuiltInQuote[] = Object.freeze([
  {
    text: 'Valeu a pena? Tudo vale a pena se a alma não é pequena.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'Deus quer, o homem sonha, a obra nasce.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'Quem quer passar além do Bojador tem que passar além da dor.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'Deus ao mar o perigo e o abismo deu, mas nele é que espelhou o céu.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'O mito é o nada que é tudo.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'O sonho é ver as formas invisíveis da distância imprecisa.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'Ó mar anterior a nós, teus medos tinham coral e praias e arvoredos.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'O poeta é um fingidor. Finge tão completamente que chega a fingir que é dor a dor que deveras sente.',
    author: 'Fernando Pessoa',
    source: 'Autopsicografia, 1932',
  },
  {
    text: 'Para ser grande, sê inteiro: nada teu exagera ou exclui. Sê todo em cada coisa. Põe quanto és no mínimo que fazes.',
    author: 'Ricardo Reis (Fernando Pessoa)',
    source: 'Odes de Ricardo Reis, 1946',
  },
  {
    text: 'Segue o teu destino, rega as tuas plantas, ama as tuas rosas.',
    author: 'Ricardo Reis (Fernando Pessoa)',
    source: 'Odes de Ricardo Reis, 1946',
  },
  {
    text: 'Sábio é o que se contenta com o espetáculo do mundo.',
    author: 'Ricardo Reis (Fernando Pessoa)',
    source: 'Odes de Ricardo Reis, 1946',
  },
  {
    text: 'Vem sentar-te comigo, Lídia, à beira do rio.',
    author: 'Ricardo Reis (Fernando Pessoa)',
    source: 'Odes de Ricardo Reis, 1946',
  },
  {
    text: 'O meu olhar é nítido como um girassol.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Porque eu sou do tamanho do que vejo e não do tamanho da minha altura.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Sinto-me nascido a cada momento para a eterna novidade do Mundo.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Creio no mundo como num malmequer, porque o vejo.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Há metafísica bastante em não pensar em nada.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Pensar incomoda como andar à chuva quando o vento cresce e parece que chove mais.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'O Tejo é mais belo que o rio que corre pela minha aldeia, mas o Tejo não é mais belo que o rio que corre pela minha aldeia.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'O amor é uma companhia. Já não sei andar só pelos caminhos.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Sou um guardador de rebanhos. O rebanho é os meus pensamentos.',
    author: 'Alberto Caeiro (Fernando Pessoa)',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Fora isso, tenho em mim todos os sonhos do mundo.',
    author: 'Álvaro de Campos (Fernando Pessoa)',
    source: 'Tabacaria, 1933',
  },
  {
    text: 'Ah, todo o cais é uma saudade de pedra!',
    author: 'Álvaro de Campos (Fernando Pessoa)',
    source: 'Ode Marítima, 1915',
  },
  {
    text: 'As armas e os barões assinalados, que da Ocidental praia Lusitana...',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'Cesse tudo o que a Musa antiga canta, que outro valor mais alto se alevanta.',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'Cantando espalharei por toda a parte, se a tanto me ajudar o engenho e arte.',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'E se mais mundo houvera, lá chegara.',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'Amor é fogo que arde sem se ver, é ferida que dói, e não se sente.',
    author: 'Luís de Camões',
    source: 'Rimas, 1595',
  },
  {
    text: 'Mudam-se os tempos, mudam-se as vontades, muda-se o ser, muda-se a confiança.',
    author: 'Luís de Camões',
    source: 'Rimas, 1595',
  },
  {
    text: 'Sete anos de pastor Jacob servia Labão, pai de Raquel, serrana bela.',
    author: 'Luís de Camões',
    source: 'Rimas, 1595',
  },
  {
    text: 'Transforma-se o amador na cousa amada, por virtude do muito imaginar.',
    author: 'Luís de Camões',
    source: 'Rimas, 1595',
  },
  {
    text: 'Eu cantarei de amor tão docemente, por uns termos em si tão concertados.',
    author: 'Luís de Camões',
    source: 'Rimas, 1595',
  },
  {
    text: 'Amai para entendê-las! Pois só quem ama pode ter ouvido capaz de ouvir e de entender estrelas.',
    author: 'Olavo Bilac',
    source: 'Poesias, 1888',
  },
  {
    text: 'Ama, com fé e orgulho, a terra em que nasceste!',
    author: 'Olavo Bilac',
    source: 'Poesias Infantis, 1904',
  },
  {
    text: 'Longe do estéril turbilhão da rua, beneditino, escreve!',
    author: 'Olavo Bilac',
    source: 'Tarde, 1919',
  },
  {
    text: 'Amo o teu viço agreste e o teu aroma de virgens selvas e de oceano largo!',
    author: 'Olavo Bilac',
    source: 'Tarde, 1919',
  },
  {
    text: 'Ó Formas alvas, brancas, Formas claras de luares, de neves, de neblinas!',
    author: 'Cruz e Sousa',
    source: 'Broquéis, 1893',
  },
  {
    text: 'Ser poeta é ser mais alto, é ser maior do que os homens! Morder como quem beija!',
    author: 'Florbela Espanca',
    source: 'Charneca em Flor, 1931',
  },
  {
    text: 'Eu quero amar, amar perdidamente!',
    author: 'Florbela Espanca',
    source: 'Charneca em Flor, 1931',
  },
  {
    text: 'Oh! bendito o que semeia livros... livros à mão cheia... e manda o povo pensar!',
    author: 'Castro Alves',
    source: 'Espumas Flutuantes, 1870',
  },
  {
    text: "O livro caindo n'alma é germe que faz a palma, é chuva que faz o mar.",
    author: 'Castro Alves',
    source: 'Espumas Flutuantes, 1870',
  },
  {
    text: 'Minha terra tem palmeiras, onde canta o Sabiá.',
    author: 'Gonçalves Dias',
    source: 'Primeiros Cantos, 1846',
  },
  {
    text: 'Não chores, meu filho; não chores, que a vida é luta renhida: viver é lutar.',
    author: 'Gonçalves Dias',
    source: 'Últimos Cantos, 1851',
  },
  {
    text: 'Oh! que saudades que tenho da aurora da minha vida, da minha infância querida que os anos não trazem mais!',
    author: 'Casimiro de Abreu',
    source: 'As Primaveras, 1859',
  },
  {
    text: 'Que amor, que sonhos, que flores, naquelas tardes fagueiras à sombra das bananeiras, debaixo dos laranjais!',
    author: 'Casimiro de Abreu',
    source: 'As Primaveras, 1859',
  },
  {
    text: 'Vai-se a primeira pomba despertada...',
    author: 'Raimundo Correia',
    source: 'Sinfonias, 1883',
  },
  {
    text: 'Na mão de Deus, na sua mão direita, descansou afinal meu coração.',
    author: 'Antero de Quental',
    source: 'Sonetos, 1886',
  },
  {
    text: 'Sonho que sou um cavaleiro andante.',
    author: 'Antero de Quental',
    source: 'Sonetos, 1886',
  },
  {
    text: 'Vais encontrar o mundo, disse-me meu pai, à porta do Ateneu. Coragem para a luta.',
    author: 'Raul Pompeia',
    source: 'O Ateneu, 1888',
  },
  {
    text: 'O sertanejo é, antes de tudo, um forte.',
    author: 'Euclides da Cunha',
    source: 'Os Sertões, 1902',
  },
  {
    text: 'Eu, Marília, não sou algum vaqueiro, que viva de guardar alheio gado.',
    author: 'Tomás Antônio Gonzaga',
    source: 'Marília de Dirceu, 1792',
  },
  {
    text: 'Pescador da barca bela, onde vais pescar com ela, tão louçã, tão gentil?',
    author: 'Almeida Garrett',
    source: 'Folhas Caídas, 1853',
  },
  {
    text: 'Sobre a nudez forte da verdade, o manto diáfano da fantasia.',
    author: 'Eça de Queirós',
    source: 'A Relíquia, 1887',
  },
  {
    text: 'A poesia existe nos fatos.',
    author: 'Oswald de Andrade',
    source: 'Manifesto da Poesia Pau-Brasil, 1924',
  },
  {
    text: 'São Paulo! comoção de minha vida...',
    author: 'Mário de Andrade',
    source: 'Pauliceia Desvairada, 1922',
  },
  {
    text: 'Verdes mares bravios de minha terra natal, onde canta a jandaia nas frondes da carnaúba.',
    author: 'José de Alencar',
    source: 'Iracema, 1865',
  },
  {
    text: 'A vida é uma ópera, e uma grande ópera.',
    author: 'Machado de Assis',
    source: 'Dom Casmurro, 1899',
  },
  {
    text: 'O meu fim evidente era atar as duas pontas da vida, e restaurar na velhice a adolescência.',
    author: 'Machado de Assis',
    source: 'Dom Casmurro, 1899',
  },
  {
    text: 'Não te irrites se te pagarem mal um benefício: antes cair das nuvens que de um terceiro andar.',
    author: 'Machado de Assis',
    source: 'Memórias Póstumas de Brás Cubas, 1881',
  },
  {
    text: 'Olha estas velhas árvores, mais belas do que as árvores novas, mais amigas.',
    author: 'Olavo Bilac',
    source: 'Poesias, 1902',
  },
]);
