export interface BuiltInQuote {
  readonly text: string;
  readonly author: string;
  readonly source: string;
}

export const BUILT_IN_QUOTES: readonly BuiltInQuote[] = Object.freeze([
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
    text: 'Tudo vale a pena se a alma não é pequena.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'Deus quer, o homem sonha, a obra nasce.',
    author: 'Fernando Pessoa',
    source: 'Mensagem, 1934',
  },
  {
    text: 'Ó mar salgado, quanto do teu sal são lágrimas de Portugal!',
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
    text: 'O poeta é um fingidor. Finge tão completamente que chega a fingir que é dor a dor que deveras sente.',
    author: 'Fernando Pessoa',
    source: 'Autopsicografia, 1932',
  },
  {
    text: 'Navegar é preciso, viver não é preciso.',
    author: 'Fernando Pessoa',
    source: 'Ode Marítima, 1915',
  },
  {
    text: 'Para ser grande, sê inteiro: nada teu exagera ou exclui.',
    author: 'Fernando Pessoa',
    source: 'Odes, 1946',
  },
  {
    text: 'Vem sentar-te comigo, Lídia, à beira do rio.',
    author: 'Fernando Pessoa',
    source: 'Odes, 1946',
  },
  {
    text: 'O Tejo é mais belo que o rio que corre pela minha aldeia, mas o Tejo não é mais belo que o rio que corre pela minha aldeia.',
    author: 'Fernando Pessoa',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'O amor é uma companhia. Já não sei andar só pelos caminhos.',
    author: 'Fernando Pessoa',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Há metafísica bastante em não pensar em nada.',
    author: 'Fernando Pessoa',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'Sou um guardador de rebanhos. O rebanho é os meus pensamentos.',
    author: 'Fernando Pessoa',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'O meu olhar é nítido como um girassol.',
    author: 'Fernando Pessoa',
    source: 'Poemas de Alberto Caeiro, 1946',
  },
  {
    text: 'As armas e os barões assinalados, que da Ocidental praia Lusitana...',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'Cessem do sábio Grego e do Troiano as navegações grandes que fizeram.',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'Cantando espalharei por toda a parte, se a tanto me ajudar o engenho e arte.',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'Esta é a ditosa pátria minha amada.',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'E também as memórias gloriosas daqueles Reis que foram dilatando a Fé, o Império, e as terras viciosas.',
    author: 'Luís de Camões',
    source: 'Os Lusíadas, 1572',
  },
  {
    text: 'Ó glória de mandar, ó vã cobiça...',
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
    text: 'Busque Amor novas artes, novo engenho, para matar-me, e novas esquivanças.',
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
    text: 'Tanto de meu estado me acho incerto, que em vivo ardor tremendo estou de frio.',
    author: 'Luís de Camões',
    source: 'Rimas, 1595',
  },
  {
    text: 'Alma minha gentil, que te partiste tão cedo desta vida descontente.',
    author: 'Luís de Camões',
    source: 'Rimas, 1595',
  },
  {
    text: 'Erros meus, má fortuna, amor ardente em minha perdição se conjuraram.',
    author: 'Luís de Camões',
    source: 'Rimas, 1595',
  },
  {
    text: 'Ora (direis) ouvir estrelas! Certo perdeste o senso!',
    author: 'Olavo Bilac',
    source: 'Via Láctea, 1888',
  },
  {
    text: 'Ama, com fé e orgulho, a terra em que nasceste!',
    author: 'Olavo Bilac',
    source: 'Poesias, 1888',
  },
  {
    text: 'Criança! não verás nenhum país como este!',
    author: 'Olavo Bilac',
    source: 'Poesias, 1888',
  },
  {
    text: 'Longe do estéril turbilhão da rua, beneditino, escreve!',
    author: 'Olavo Bilac',
    source: 'Poesias, 1888',
  },
  {
    text: 'Olha estas velhas árvores, mais belas do que as árvores novas, mais amigas.',
    author: 'Olavo Bilac',
    source: 'Poesias, 1888',
  },
  {
    text: 'Salve, lindo pendão da esperança, salve, símbolo augusto da paz!',
    author: 'Olavo Bilac',
    source: 'Hino à Bandeira, 1906',
  },
  {
    text: 'Vozes veladas, veludosas vozes, volúpias dos violões, vozes veladas.',
    author: 'Cruz e Sousa',
    source: 'Broquéis, 1893',
  },
  {
    text: 'Ó Formas alvas, brancas, Formas claras de luares, de neves, de neblinas!',
    author: 'Cruz e Sousa',
    source: 'Broquéis, 1893',
  },
  {
    text: 'Ser poeta é ser mais alto, é ser maior do que os homens! Morder como quem beija!',
    author: 'Florbela Espanca',
    source: 'Livro de Mágoas, 1919',
  },
  {
    text: 'Eu quero amar, amar perdidamente!',
    author: 'Florbela Espanca',
    source: 'Charneca em Flor, 1931',
  },
  {
    text: 'A praça é do povo como o céu é do condor.',
    author: 'Castro Alves',
    source: 'Espumas Flutuantes, 1870',
  },
  {
    text: 'Oh! bendito o que semeia livros... livros à mão cheia... e manda o povo pensar!',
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
    text: 'Vai-se a primeira pomba despertada...',
    author: 'Raimundo Correia',
    source: 'Sinfonias, 1883',
  },
  {
    text: 'Vais encontrar o mundo, disse-me meu pai, à porta do Ateneu.',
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
    text: 'Minha bela Marília, tudo passa; a sorte deste mundo é mal segura.',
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
    source: 'Manifesto Pau-Brasil, 1924',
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
    text: 'Há anos raiou no céu fluminense uma nova estrela.',
    author: 'José de Alencar',
    source: 'Senhora, 1875',
  },
  {
    text: 'Menina e moça me levaram de casa de minha mãe para muito longe.',
    author: 'Bernardim Ribeiro',
    source: 'Menina e Moça, 1554',
  },
  {
    text: 'Era no tempo do rei.',
    author: 'Manuel Antônio de Almeida',
    source: 'Memórias de um Sargento de Milícias, 1852',
  },
]);
