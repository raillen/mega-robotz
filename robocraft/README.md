# RoboCraft

Gerador procedural de robôs modulares para um jogo tático isométrico, no estilo Medabots com Pokémon.

Cada robô tem um chassi fixo (como o Tinpet de Medabots) com **7 encaixes**: cabeça, tronco, braço direito, braço esquerdo, perna direita, perna esquerda e acessório. Toda peça é gerada a partir de uma **receita** pequena, então qualquer peça encaixa em qualquer robô, e o drop pode copiar só a receita.

Especificação: doc "Robôs modulares: análise da ideia e referências", seção "Gerador procedural de robôs".

## O que já funciona

- **Chassi** com 7 encaixes, duas armações (larga e esguia) e um envelope por encaixe. O robô tem 1,80 m e 5,8 cabeças de altura.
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
- **Raridade** muda só o detalhe (placas, faixas emissivas, ogivas), nunca a silhueta.
- **Pontos nomeados** para animação e efeitos: `saida_disparo`, `ponta_lamina`, `ponto_impacto`, `tubo_missil_1…n`, `emissor`, `olho` (e `olho_2` na hidra), `nucleo`, `propulsor_1/2`, `cauda`, `pe`…
- **LOD0 a LOD2**.
- **Exportação GLB** sem Three.js. Cada encaixe é um nó, cada ponto é um nó vazio `ponto:<id>` e a receita vai em `extras`.
- **Miniatura PNG isométrica** feita em software, sem navegador.
- **Diagnósticos em pt-BR** em vez de exceções: família sem gerador, montagem inválida, peça fora do envelope, acima do orçamento.

Ainda sem gerador: canhão, cone, defesa, suporte e armas na cabeça ou na mochila. Pedir uma dessas devolve um diagnóstico.

## Como usar

```bash
npm install
npm test          # 15 testes
npm run typecheck
npm run bake      # gera exemplos em out/ (GLB, receita JSON, PNG, LOD)
npm run dev       # visualizador em http://127.0.0.1:3020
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
  "versaoGerador": 1
}
```

Os números de batalha (dano, peso, alcance, munição) vêm da tabela autoral em `src/model/catalog.ts`, pelo campo `modelo`. O gerador só traduz esses números em forma: o peso vira volume, o alcance vira comprimento do cano e a munição vira número de tubos.

## Estrutura

| Pasta | O que tem |
| --- | --- |
| `src/model` | Contrato de dados, chassi e envelopes, famílias de arma, tabela de modelos |
| `src/generators` | Braço, armas, corpo, peça (validação) e robô (montagem e sorteio) |
| `src/core` | PRNG determinístico e PNG (copiados do VehicleCraft), malhas low-poly |
| `src/export` | GLB e miniatura |
| `src/viewer` | Visualizador Vite + Three.js |
| `src/cli` | `bake` |
| `tests` | Envelope, pontos, determinismo, orçamento, GLB, LOD e miniatura |

## Origem

O PRNG, o codificador PNG, o `tsconfig` e as regras de determinismo vêm do [VehicleCraft](https://github.com/raillen/vehiclecraft). As convenções estão em `AGENTS.md`.
