# Mega Robotz

Jogo tático isométrico de batalhas por turnos com robôs montados por peças, numa mistura de Pokémon com Medabots.

## Pastas

- `robocraft/`: gerador procedural de robôs e peças (TypeScript). Exporta GLB, receitas em JSON e miniaturas.

## Visualizador online

O visualizador do RoboCraft é publicado no GitHub Pages pelo workflow `.github/workflows/pages.yml`, a cada push no `main` que mexa em `robocraft/`.

- Endereço: https://raillen.github.io/mega-robotz/
- Para ligar uma vez: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
- Os testes rodam antes do build; se algum falhar, nada é publicado.
