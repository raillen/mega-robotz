# O que vem depois

Todas as etapas do roadmap foram implementadas, integradas ao estúdio e verificadas com testes automatizados e validação de GLB.

## Visual e variedade

1. ~~**Membros mais orgânicos**: hoje a perna e o braço são só prismas retos — adicionar coxa, joelho e canela distintos, ombro com ombreira separada do antebraço, e pés articulados com silhueta de mecha.~~ ✔
2. ~~**Detalhes de superfície**: chanfros nas placas, entradas de ar, parafusos nos encaixes, antenas na cabeça.~~ ✔
3. ~~**Diferenciar famílias de verdade**: hoje as 9 famílias mudam cor e pequenos detalhes; dar a cada família um motivo próprio — Besouro com chifre e carapaça, Raposa com orelhas e cauda, Coruja com asas dobradas nas costas, etc.~~ ✔
4. ~~**Proporções por peça**: além das 3 armações (leve/média/pesada), deixar o usuário ajustar altura de perna, largura de ombro e tamanho de cabeça.~~ ✔
5. ~~**Mais formatos de cabeça**: variar o crânio (redondo, achatado, alongado), não só o visor e a crista.~~ ✔ (`cranio: 'redondo' | 'achatado' | 'alongado'` nas 15 famílias em `motifs.ts` + proporções em `body.ts`).
6. ~~**Mais famílias visuais**: tubarão, escorpião, aranha, tartaruga, dragão, ninja (hoje temos 9 de um catálogo possível bem maior).~~ ✔ (15 famílias visuais completas em `contract.ts`, `motifs.ts`, `catalog.ts` e `body.ts`, incluindo `tubarao`, `escorpiao`, `aranha`, `tartaruga`, `dragao` e `ninja`).
7. ~~**Estado "quebrada"**: quando uma peça perde toda a vida no combate, soltar um pedaço da malha e mostrar faíscas no ponto de quebra (já deixamos `sparkPointIds` e `detachRegion` preparados).~~ ✔ (`pecasQuebradas` em `appearance.ts`/`studio.ts`, desacoplamento de `detachRegion` + faíscas contínuas em `sparkPointIds` no `viewport.ts` e controles em `panel.ts`).

## Pintura e texturas

8. ~~**Texturas PBR de verdade**: normal map, rugosidade e metalicidade por região (hoje só o albedo é textura, o resto é um número plano).~~ ✔ (`bakeRegionMaps`, mapas PBR editáveis, presets, desgaste/ferrugem/amassado e upload por canal).
9. ~~**Atlas e padrões de pintura**: listras, camuflagem, meio a meio, decalque no peito e número da unidade.~~ ✔ (`src/core/materials/atlas.ts` com atlas procedural 2×2, padrões `solido | listras | camuflagem | meio_a_meio`, decalques no peito e número da unidade renderizados em tempo real e no GLB).

## Armas e combate

10. ~~**As 4 categorias de arma que faltam**: `canhao` (arco), `cone` (leque), `defesa` (escudo físico) e `suporte` (emissor).~~ ✔ (todas as 10 categorias marcadas `implemented: true` em `weapons.ts`, com geradores dedicados em `arm-weapons.ts` e catálogo completo em `catalog.ts`).
11. ~~**Armas de cabeça e de mochila**: o contrato já reserva `cabeca` e `acessorio` como encaixes válidos, mas hoje só os braços carregam arma.~~ ✔ (3 armas de cabeça `BSR-CB-MS`, `DMN-CB-OP`, `ARN-CB-SP` e 5 armas dorsais `CRC-AC-CN`, `DRG-AC-MS`, `FLC-AC-OP`, `TRT-AC-DF`, `NNJ-AC-SP` geradas em `body.ts` e selecionáveis no painel).
12. ~~**Tipos de perna além de bípede**: rodas, esteiras, flutuação e multi-perna já estão no modelo de catálogo, mas só há um gerador de perna bípede.~~ ✔
13. ~~**Drop fiel no combate**: ao derrotar um robô, sortear uma peça com peso dobrado na mais danificada e copiar exatamente a receita dela (com a origem preenchida).~~ ✔ (`src/model/drop.ts` com `computeDropWeights` e `rollCombatDrop` determinístico, peso ×2 na mais danificada, cópia fiel de `PartRecipe` com `origem` e simulador interativo na aba Animação).

## Viewer e exportação

14. ~~**Miniaturas com WebGL**: hoje a miniatura é um renderizador de software simples; trocar por snapshot do próprio Three.js fica mais nítido e fiel ao que aparece na tela.~~ ✔ (`src/viewer/thumbs.ts` com renderer WebGL offscreen único reutilizado, iluminação de estúdio e fallback CPU automático).
15. ~~**Animações de teste no viewer**: respiração parada, ciclo de caminhada e disparo da arma, só pra validar que os encaixes se mexem sem atravessar um ao outro.~~ ✔ (rig completo + solver de autocolisão de cápsulas + animações biomecânicas condicionadas às peças e armas + Robô Escorpião clássico com ataque de ferrão).
16. ~~**RetroCraft Fase 2**: trocar shader ao vivo (Mecha anos 90, PS1 com jitter e UV afim, Desenho animado, Dreamcast com neblina).~~ ✔ (7 shaders em tempo real em `pbr.ts`/`viewport.ts`: `pbr`, `estilizado`, `mecha90`, `desenho`, `ps1` com vertex snap + wobble UV afim + Bayer 4×4 + RGB555, `dreamcast` com neblina atmosférica, e `holograma`).
17. ~~**Estúdio completo**: alternar o braço da arma de assinatura (esquerdo/direito), salvar favoritos no navegador, histórico de alterações e desfazer/refazer mais rico.~~ ✔ (`arma.ladoAssinatura` espelhando braços esquerdo/direito, favoritos persistidos em `localStorage` via `src/studio/favorites.ts`, histórico com undo/redo e botão de restaurar completo).
18. ~~**Esqueleto no GLB**: hoje exportamos nós rígidos; adicionar skinning simples (pesos 100% por osso) e clipes de caminhar/respirar/piscar prontos pro Godot e Unity.~~ ✔ (`src/export/glb.ts` exporta `skins[0]` com ossos rígidos, `JOINTS_0`/`WEIGHTS_0` 100% por osso e clipes glTF 2.0 `Caminhar`, `Respirar` e `Piscar`).
19. ~~**Validação automática de GLB**: rodar um validador glTF no `npm run bake` pra garantir que nenhum arquivo saia fora do padrão.~~ ✔ (`src/export/validate-glb.ts` executado automaticamente no `npm run bake` sobre todos os GLBs de robôs e peças).
