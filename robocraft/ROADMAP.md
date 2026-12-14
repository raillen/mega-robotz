# Próximos passos

Ordem do doc ("Gerador procedural de robôs: primeira especificação").

1. ~~Chassi com 7 encaixes e anéis~~ ✔
2. ~~Braço com lâmina, tiro, explosivo e óptico~~ ✔
3. ~~Testes de envelope, pontos nomeados e determinismo~~ ✔
4. ~~Visualizador e exportação GLB, miniatura e LOD~~ ✔
5. ~~Impacto (punho, martelo, broca) e rajada (metralhadora giratória)~~ ✔. Faltam canhão, cone, defesa e suporte.
6. Armas na cabeça (explosivo leve, olho óptico) e na mochila (canhão de ombro, casulo, drone).
7. Estado "quebrada": soltar a região de destaque e emitir faíscas nos pontos de dano.
8. Pernas por classe de locomoção, iguais nos dois lados. O Medarot Brave usa 7 classes: bípede, voador, flutuante, multipernas, rodas, tanque e aquático. Começar por tanque, flutuante e multipernas, que mudam mais a silhueta.
9. Drop: a peça mais danificada pesa ×2. Copiar a receita da peça derrotada.
10. ~~Mais famílias visuais~~ ✔ 9 motivos em src/model/motifs.ts. Próximos candidatos: tubarão, escorpião, aranha, tartaruga, dragão, ninja.
11. Variar o crânio por motivo (redondo, achatado, alongado), além da coroa e do rosto.
12. ~~Paleta por motivo no visualizador~~ ✔ Cada família tem paleta de fábrica, e o RoboCraft Studio pinta, troca acabamento e proporções.
13. Personalização, próximas rodadas: decalques e números no peito, padrões de pintura (listras, camuflagem, meio a meio), escolher de que lado fica a arma de assinatura, e salvar robôs favoritos no navegador.
14. Miniaturas dos cartões pela própria cena WebGL (hoje são feitas em software, com sombra no chão).

## Novos arquétipos planejados

- **Robô Escorpião**: arquétipo aracnídeo blindado completo, com:
  - Cefalotórax baixo e largo com carapaça segmentada e visor frontal múltiplo;
  - 8 patas articuladas em arco lateral (4 por lado com rig independente e marcha aracnídea baixa);
  - Pedipalpos frontais robustos terminando em pinças/quelas mecânicas articuladas;
  - Cauda segmentada arqueada sobre o dorso com télson/bulbo de energia e ferrão perfurante;
  - Animações exclusivas: marcha aracnídea estável, corrida defensiva com pinças abertas, esmagamento duplo de pinças e ataque de ferrão sobre a cabeça.

## Integração com o RetroCraft

O [RetroCraft](https://github.com/raillen/retrocraft) gera personagens; o RoboCraft gera robôs rígidos. O núcleo geométrico, as faixas de orçamento e o visual retrô servem aos dois. A anatomia (corpo, rosto, cabelo, roupa) e a interface em React não.

15. ~~Fase 1: formas arredondadas~~ ✔ Loft superelíptico, cantos em quarto de círculo, normais suaves, faixas de orçamento por era e contorno por casca invertida.
16. Fase 2: estilos de era no Studio. Escolher entre os presets do RetroCraft que cabem em robô (Mecha 90s, PS1 JRPG, Cel-shaded, Dreamcast arcade): ajuste de vértice à grade, UV afim, pontilhado Bayer e névoa, só no visualizador. A peça e o GLB não mudam.
17. Fase 3: atlas de textura procedural. Frisos, parafusos, números e decalques pintados num atlas pequeno (base para o item 13), em vez de mais geometria.
18. Fase 4: esqueleto rígido e animação. Um osso por encaixe, pesos 1 por peça, e o ciclo de andar e o piscar adaptados de `animation/locomotion.ts` e `animation/blink.ts`. O GLB passa a levar a animação.
19. Fase 5: validador de glTF do RetroCraft rodando no `bake`, para garantir que o GLB abre em qualquer motor.
