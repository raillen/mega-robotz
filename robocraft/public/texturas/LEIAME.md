# Texturas prontas

Esta pasta fica fora do Git. Coloque aqui as suas texturas com:

```
npm run texturas -- <pasta com os PNGs>
```

O visualizador procura estes arquivos (1024 px, repetindo sem emenda):

- `plastico-branco_albedo.png`, `_normal.png`, `_roughness.png`: armadura e destaque, tingidos com a cor da família.
- `metal-pintado-lascado_albedo.png`, `_normal.png`, `_roughness.png`, `_metallic.png`: armadura no acabamento metálico.
- `metal-gunmetal_albedo.png`, `_normal.png`, `_roughness.png`: juntas.
- `paineis-trim_normal.png` (e os outros dois mapas): linhas de painel no relevo da armadura.
- `mascara-desgaste.png`: arranhões por cima da armadura.

Normal no padrão OpenGL (Y para cima), rugosidade em tons de cinza, metal em branco.
O que faltar volta para os materiais assados. Com as texturas presentes, aparece o botão de texturas na barra da câmera.
