# Regras do projeto (para pessoas e agentes)

Herdadas do VehicleCraft, adaptadas aos robôs.

1. **Núcleo headless.** `src/model`, `src/core`, `src/generators`, `src/export` e `src/studio` não usam DOM, Three.js, `Math.random` nem relógio. Só `src/viewer` desenha.
2. **Determinismo.** Toda aleatoriedade vem de `createComponentRng(seed, modelo, versaoGerador, componente)`. Mesma receita e mesma versão geram o mesmo hash e o mesmo GLB, byte a byte.
3. **Mudou a forma? Suba `GENERATOR_VERSION`.** Receitas antigas guardam a versão com que nasceram.
4. **Atributo manda na forma.** Os números ficam em `catalog.ts`. O gerador não inventa atributo.
5. **Envelope é lei.** Toda peça cabe no envelope do seu encaixe (`chassis.ts`). O teste percorre toda peça, raridade, armação e várias seeds.
6. **Convenção de lado.** Peças são desenhadas para o lado esquerdo (+X para fora). O lado direito é espelhado, com o sentido dos triângulos invertido.
7. **Pontos obrigatórios.** Cada família de arma exige o seu ponto nomeado (`weapons.ts`).
8. **Orçamento.** O LOD0 não tem teto: a forma vem primeiro (hoje um robô fica entre 16 mil e 28 mil triângulos). Os números de `part.ts` e o `ROBOT_TRIANGLE_BUDGET` só avisam quando algo explode. O LOD2 continua barato, até 2.800 triângulos, e o LOD1 sempre tem menos que o LOD0.
9. **Diagnósticos em pt-BR**, com `message`, `hint` e `path`. Receita ruim vira diagnóstico, não exceção.
10. **TypeScript estrito**, sem `any`. Testes com `tsx --test`.
11. **Editor por comandos.** Toda ação do RoboCraft Studio é um comando de `src/studio/studio.ts`, testável sem navegador. A interface só chama comandos e redesenha. Arrastar um controle usa `mergeKey` para virar um passo só no histórico.
12. **Aparência não muda a peça.** Cores, acabamento e proporções ficam em `aparencia` na receita do robô. Entram no hash do robô e no GLB, nunca no hash da peça.
13. **Forma arredondada pelo construtor, não pela peça.** Os geradores continuam pedindo `pushBox`, `pushFrustum`, `pushBeam` e `pushCylinder`. O estilo do construtor (`ShapeStyle` em `mesh.ts`) decide se a forma sai arredondada, pelo tamanho e pelo LOD. Peça nova não precisa saber de loft.
14. **Nada solto.** Todo detalhe afunda na superfície em que encosta (`frontZ`, `topY`, `sideX`, `attachCenter` e `probeSurface` em `sketch.ts` acham essa superfície por raio). Encostar não basta: a escala de proporção abre a fresta. O teste `connectivity.test.ts` exige que cada peça, em toda raridade e LOD, e cada robô montado, também nas proporções extremas, seja um bloco só (`core/geometry/connectivity.ts`).
15. **Material assado, não pintado no shader.** Os mapas PBR (cor, normal, metal e rugosidade) saem de `core/materials/recipes.ts`, na CPU e determinísticos. O visualizador, a miniatura PBR e o GLB usam os mesmos mapas. Receita nova de material entra lá, nunca só no `viewer`.
16. **Texturas de terceiros fora do Git.** Imagens de bancos de imagem (como as do Envato) só entram em `public/texturas/`, que o `.gitignore` ignora. O código lê esses arquivos se existirem e cai nos mapas assados se não existirem. Nunca faça commit delas nem de imagens geradas a partir delas.
