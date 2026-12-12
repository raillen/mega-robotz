# RoboCraft

Gerador procedural de robôs modulares para um jogo tático isométrico, no estilo Medabots com Pokémon.

Cada robô tem um chassi fixo (como o Tinpet de Medabots) com **7 encaixes**: cabeça, tronco, braço direito, braço esquerdo, perna direita, perna esquerda e acessório. Toda peça é gerada a partir de uma **receita** pequena, então qualquer peça encaixa em qualquer robô, e o drop pode copiar só a receita.

Especificação: doc "Robôs modulares: análise da ideia e referências", seção "Gerador procedural de robôs".

## O que já funciona

- **Chassi** com 7 encaixes, duas armações (larga e esguia) e um envelope por encaixe. O robô padrão tem 1,80 m e 5,8 cabeças de altura, mas a altura é livre (veja Proporções).
- **Braços com 6 famílias de arma**:
  - **Lâmina**: na mão (cutelo) ou no antebraço (ferrão).
  - **Impacto**: punho gigante, martelo ou broca no lugar da mão.
  - **Tiro**: o antebraço termina em arma, com cano que cresce com o alcance.
  - **Rajada**: metralhadora giratória na frente do antebraço, de 3 a 6 canos.
  - **Explosivo**: casulo de mísseis no antebraço. Munição vira número de tubos.
  - **Óptico**: canhão de laser com lente emissiva e aletas de resfriamento.
- **9 famílias visuais (motivos)**, cada uma com cabeça, tronco, pernas, costas e duas armas próprias:

  | Família | Coroa | Rosto | Peito | Costas | Arma de assinatura |
  |---|---|---|---|---|---|
  | Vespa | antenas | visor | núcleo | asas de inseto | ferrão |
  | Couraceiro | crista | visor | núcleo | tanques | cutelo |
  | Besouro | chifre bifurcado | olhos duplos, mandíbula | placa em V | élitro | metralhadora |
  | Lucano | pinças | olhos compostos | brasão | élitro | tesoura |
  | Falcão | crista em V | fenda, bico | placa em V | asas de ave | rifle |
  | Lobo | orelhas | olhos duplos, focinho | grade | cauda | garra |
  | Demônio | chifres curvos | fenda, mandíbula | placa em V | asas de morcego | olho laser |
  | Cavaleiro | pluma | fenda em T | brasão | capa | espada |
  | Hidra | duas cabeças | monoolho, focinho | grade | cauda | metralhadora |

  A tabela de traços está em `src/model/motifs.ts`. Mudar um traço é mudar uma linha.

  ![As 9 famílias, da esquerda para a direita na ordem da tabela](docs/familias.png)
- **Proporções livres**: sete controles (altura, pernas, tronco, braços, cabeça, ombros e grossura) vão do brinquedo de 3 cabeças ao herói de 8. O corpo é montado a partir do chão, então os pés nunca saem do piso e a cabeça sempre fica em cima do tronco.

  ![O mesmo besouro com seis proporções, do chibi ao herói](docs/proporcoes.png)

- **Locomoção como peça de perna**, como em Medarot: além do bípede há esteira, rodas, propulsor flutuante e quatro patas, em 16 peças novas (8 pares). As duas pernas de um robô sorteado são sempre do mesmo modelo, e no editor qualquer perna encaixa em qualquer robô.

  ![Esteira, rodas, propulsor flutuante e quatro patas](docs/locomocao.png)

- **Raridade** muda só o detalhe (placas, faixas emissivas, ogivas), nunca a silhueta.
- **Pontos nomeados** para animação e efeitos: `saida_disparo`, `ponta_lamina`, `ponto_impacto`, `tubo_missil_1…n`, `emissor`, `olho` (e `olho_2` na hidra), `nucleo`, `propulsor_1/2`, `cauda`, `pe`…
- **Formas arredondadas** (desde a versão 4 do gerador): caixas, vigas e cilindros grandes viram cascos moldados, com cantos em quarto de círculo, seção de superelipse e normais suaves. Vem do loft do [RetroCraft](https://github.com/raillen/retrocraft) (`src/core/geometry/loft.ts`). Desde a versão 5 só o detalhe mínimo (abaixo de 1,5 cm) fica chapado, e o robô ganha juntas em bola, ombros em cúpula, punhos e botas grandes, no estilo Medarot R.

  ![Antes e depois da versão 5: os mesmos cinco robôs](docs/medarot-antes-depois.png)

  ![Antes e depois: cada par mostra o mesmo robô no LOD2 (leve) e no LOD0 (completo)](docs/formas.png)
- **LOD0 a LOD2**: desde a versão 5 o LOD0 não tem teto de triângulos (16 mil a 28 mil por robô), o LOD1 fica perto de 7 mil e o LOD2 continua leve, até 2.800, com chanfros baratos no lugar das cúpulas.
- **Materiais PBR do VehicleCraft** (desde a versão 6): cada região ganha mapas de cor, normal, metal e rugosidade assados na CPU (`src/core/materials/recipes.ts`). A placa é tinta com casca de laranja, riscos e lascas mostrando o primer e o aço, com flocos e verniz no acabamento metálico. O acento é polímero granulado, a junta é aço escovado e o emissivo tem linhas de varredura. No Studio eles usam `MeshPhysicalMaterial` com o estúdio de softboxes do VehicleCraft passado pelo PMREM e tom ACES. O botão **Estilo desenho** volta ao toon com contorno de casca invertida, vindo do RetroCraft.

  ![Em cima o estilo desenho, embaixo o PBR, na miniatura em software](docs/pbr.png)
- **Sem peça solta** (desde a versão 6): todo detalhe afunda na superfície em que encosta, e um teste confere que cada peça, em toda raridade e LOD, e cada robô montado, também nas proporções extremas, é um bloco só. As mãos ficaram 30% maiores, com dedos encaixados na palma.
- **Mãos articuladas** (desde a versão 7): pulso com colar, palma com dorso blindado, barra dos nós dos dedos, quatro dedos de três gomos ligados por pinos de junta e polegar com bola na base. Cada família tem sua pose: punho fechado, luva meio aberta e garra aberta com pontas afiadas.
- **Texturas externas opcionais**: o Studio procura em `public/texturas/` quatro conjuntos (plástico branco, metal gunmetal, metal pintado lascado e painéis) mais uma máscara de desgaste. A cor é tingida pela paleta do robô, os painéis entram na normal da placa e a máscara mistura o desgaste. Com os arquivos no lugar, aparece o botão **Texturas** e o GLB baixado leva os mapas compostos. Sem eles, tudo volta aos mapas assados. Os arquivos ficam fora do Git, para não redistribuir imagens licenciadas: rode `npm run texturas -- <pasta>` para copiá-los. A lista de nomes está em `public/texturas/LEIAME.md`.
- **Exportação GLB** sem Three.js. Cada encaixe é um nó, cada ponto é um nó vazio `ponto:<id>` e a receita vai em `extras`. Os mapas PBR vão dentro do arquivo em PNG, com `KHR_texture_transform` e verniz por `KHR_materials_clearcoat`. `exportRobotGlb(robo, { texturas: false })` grava só os fatores.
- **Miniatura PNG isométrica** feita em software, sem navegador, no estilo desenho ou `style: 'pbr'` (lê os mesmos mapas).
- **RoboCraft Studio**, o editor no navegador, com o mesmo desenho do VehicleCraft: cena em tela cheia, cartões flutuantes nos cantos e o painel **Personalização** com quatro abas:
  - **Modelos**: um robô de fábrica por família e a seed.
  - **Peças**: cada encaixe escolhido por cartão com miniatura, raridade por peça, travar (o Aleatório não troca) e sortear só aquele encaixe. As pernas andam em par.
  - **Cores**: cor por peça ou cor única, pintura do robô inteiro ou de um encaixe só (placa, acento, junta e brilho), 9 paletas de fábrica, 7 paletas prontas, acabamento fosco, acetinado ou metálico, e cores aleatórias.
  - **Corpo**: armação, proporções (altura, pernas, tronco, braços, cabeça, ombros e grossura) e raridade do robô inteiro.
  - Desfazer e refazer, tema claro e escuro, vistas de frente, de lado e isométrica, robô girando, estilo desenho ou PBR, contorno nas quinas, LOD, e Arquivo para baixar GLB, PNG e receita ou abrir uma receita.
- **Aparência na receita** (`aparencia`): cores, acabamento e proporções viajam com o robô, entram no hash e saem no GLB (um material por cor, escala por encaixe). A peça em si não muda, então o hash da peça e o drop continuam os mesmos.

  ![O mesmo besouro com cores de fábrica, paleta neon, ouro metálico, alto e magro, baixo e forte, e um robô misto com cor única](docs/personalizacao.png)
- **Diagnósticos em pt-BR** em vez de exceções: família sem gerador, montagem inválida, peça fora do envelope, acima do orçamento.

Ainda sem gerador: canhão, cone, defesa, suporte e armas na cabeça ou na mochila. Pedir uma dessas devolve um diagnóstico.

## Como usar

```bash
npm install
npm test          # 57 testes
npm run typecheck
npm run bake      # gera exemplos em out/ (GLB, receita JSON, PNG, LOD)
npm run dev       # RoboCraft Studio em http://127.0.0.1:3020
npm run texturas -- <pasta>   # copia texturas externas para public/texturas
```

`npm run bake -- minha-seed` muda a seed dos exemplos.

## Identidade visual: as regras

Tiradas das referências (lista de Medarots do Medarot Brave na Medapedia, convenções de super robô e de mecha animal):

1. **Um robô, um motivo.** Cada Medarot nasce de um bicho, mito ou profissão. Aqui, o corpo inteiro (cabeça, tronco, pernas, costas) sai do mesmo motivo.
2. **O motivo aparece sempre nos mesmos lugares**, em ordem de força na silhueta: coroa da cabeça, costas, ombros, rosto, peito.
3. **A arma de assinatura fica no braço direito.** O sorteio de robô selvagem respeita isso; o braço esquerdo pode vir de outro motivo.
4. **Raridade não mexe na silhueta.** Só acrescenta detalhe.
5. **Nenhum desenho é copiado.** A tabela guarda traços genéricos, não modelos de franquias.

## Receita de peça

```json
{
  "encaixe": "bracoDireito",
  "familia": "vespa",
  "categoria": "explosivo",
  "montagem": "antebraco",
  "raridade": "rara",
  "modelo": "VSP-03-BD",
  "seed": "48213",
  "versaoGerador": 4
}
```

Os números de batalha (dano, peso, alcance, munição) vêm da tabela autoral em `src/model/catalog.ts`, pelo campo `modelo`. O gerador só traduz esses números em forma: o peso vira volume, o alcance vira comprimento do cano e a munição vira número de tubos.

## Estrutura

| Pasta | O que tem |
| --- | --- |
| `src/model` | Contrato de dados, chassi e envelopes, famílias de arma, tabela de modelos |
| `src/generators` | Braço, armas, corpo, peça (validação) e robô (montagem e sorteio) |
| `src/core` | PRNG determinístico e PNG (copiados do VehicleCraft), malhas low-poly e loft superelíptico (adaptado do RetroCraft) |
| `src/export` | GLB e miniatura |
| `src/studio` | Estado do editor sem DOM: comandos, desfazer e refazer, travas, abrir e salvar receita |
| `src/viewer` | RoboCraft Studio (Vite + Three.js, CSS e ícones próprios, sem dependência nova) |
| `src/cli` | `bake` |
| `tests` | Envelope, pontos, determinismo, orçamento, GLB, LOD, miniatura, aparência e comandos do estúdio |

## Origem

O PRNG, o codificador PNG, o `tsconfig`, as regras de determinismo e o desenho da interface (layout, cores, abas, cartões de escolha, histórico por comandos) vêm do [VehicleCraft](https://github.com/raillen/vehiclecraft). As convenções estão em `AGENTS.md`.

Do [RetroCraft](https://github.com/raillen/retrocraft) vêm o loft de anéis superelípticos com quadros por transporte paralelo e normais suaves (`src/core/geometry/loft.ts`), a faixa de orçamento "PS1" do LOD2 e o contorno por casca invertida. O plano para trazer o resto está no `ROADMAP.md`.
