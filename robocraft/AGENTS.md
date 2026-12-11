# Regras do projeto (para pessoas e agentes)

Herdadas do VehicleCraft, adaptadas aos robôs.

1. **Núcleo headless.** `src/model`, `src/core`, `src/generators` e `src/export` não usam DOM, Three.js, `Math.random` nem relógio. Só `src/viewer` desenha.
2. **Determinismo.** Toda aleatoriedade vem de `createComponentRng(seed, modelo, versaoGerador, componente)`. Mesma receita e mesma versão geram o mesmo hash e o mesmo GLB, byte a byte.
3. **Mudou a forma? Suba `GENERATOR_VERSION`.** Receitas antigas guardam a versão com que nasceram.
4. **Atributo manda na forma.** Os números ficam em `catalog.ts`. O gerador não inventa atributo.
5. **Envelope é lei.** Toda peça cabe no envelope do seu encaixe (`chassis.ts`). O teste percorre toda peça, raridade, armação e várias seeds.
6. **Convenção de lado.** Peças são desenhadas para o lado esquerdo (+X para fora). O lado direito é espelhado, com o sentido dos triângulos invertido.
7. **Pontos obrigatórios.** Cada família de arma exige o seu ponto nomeado (`weapons.ts`).
8. **Orçamento.** Robô inteiro até 1.500 triângulos no LOD0, que é o teto da faixa PS1 do RetroCraft. Há limites por encaixe em `part.ts`.
9. **Diagnósticos em pt-BR**, com `message`, `hint` e `path`. Receita ruim vira diagnóstico, não exceção.
10. **TypeScript estrito**, sem `any`. Testes com `tsx --test`.
