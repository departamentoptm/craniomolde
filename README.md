# CranioMolde

Da tomografia ao molde de cranioplastia, no próprio navegador. O programa lê a pasta DICOM, reconstrói a parte do crânio que falta e gera um molde de duas metades (base e tampa) para conformar o PMMA durante a cirurgia.

> **Projeto experimental.** Ferramenta de apoio ao cirurgião. Não substitui a avaliação do profissional habilitado. Leia os [termos de uso](TERMOS.md) e a [validação](VALIDACAO.md) antes de usar.

- Funciona como site estático no GitHub Pages: sem servidor, sem instalação e sem etapa de compilação.
- O exame é processado na memória do navegador. Nada é enviado e nada é gravado.
- Só usa componentes livres e gratuitos, todos incluídos neste repositório (veja [TERCEIROS.md](TERCEIROS.md)).

**Manual completo:** abra `manual.html` no site ou `docs/CranioMolde_manual.pdf`. Ele vai do salvamento do exame de imagem, em qualquer programa que exporte DICOM, até a conferência do molde impresso.

Para testar no seu computador: `python3 -m http.server 8000` nesta pasta e abra `http://localhost:8000`. Abrir o `index.html` direto do disco não funciona, porque o navegador bloqueia módulos e WebAssembly nesse caso.

## Requisitos do computador

| Item | Mínimo | Observação |
|---|---|---|
| Navegador | Chrome ou Edge 102, Firefox 114 ou Safari 16 | Testado no Chromium; veja as limitações na validação |
| Memória | 4 GB | Pico medido de 1,3 GB com 295 cortes de 512 × 512 |
| Vídeo | WebGL2 | Sem placa dedicada funciona; o 3D fica mais lento |

O programa confere esses itens ao abrir e oferece o modo simplificado quando falta memória.

## Como funciona

| Etapa do fluxo original | O que o CranioMolde faz |
|---|---|
| Importar DICOM no 3D Slicer | Lê pasta, `.zip` ou DICOMDIR; mede o espaçamento pela posição real dos cortes; corrige inclinação do gantry e obliquidade |
| Segmentar o crânio | Limiar em HU, isolamento automático do crânio e pincel para pôr ou tirar osso |
| Contorno do baffle | Desenrola o crânio em um mapa azimutal e segue a borda da falha; informa o número mínimo de pontos |
| Pontos de superfície do baffle | Espelha o lado oposto e ajusta à borda, ou continua a curvatura do osso ao redor, ou segue pontos manuais |
| Espessura e joint smoothing | Casca de espessura uniforme ou variável; a superfície suavizada do osso é a mesma usada na borda da prótese |
| Molde no Blender por booleanas | Casca, anel elíptico, nervuras e linha de separação harmônica; booleanas exatas (Manifold), sempre com sólido fechado |
| Fatiar no Creality Print ou Cura | CuraEngine em WebAssembly, com releitura e validação do G-code; ou exportação em STL/3MF |

### Sistema de coordenadas

LPS do DICOM (+X esquerda, +Y posterior, +Z superior), em milímetros, com a origem do paciente. A conversão para RAS existe só na visualização 3D. Nenhum fator de escala é aplicado. Arquivos com `LPS` no nome estão nas coordenadas do paciente e se encaixam entre si; arquivos com `MESA` estão deitados para impressão, e o relatório traz a matriz que liga os dois sistemas.

### Organização

```
index.html, css/, js/app.js, js/ui/   interface
js/core/                              cálculo (sem dependência de página; roda também no Node)
js/workers/                           processamento fora da tela principal
vendor/                               bibliotecas livres e licenças
manual.html, docs/        manual para neurocirurgiões, na página e em PDF; logotipos
tests/                                testes automatizados
tools/                                gerador das definições do fatiador
```

### Testes

Com Node 22 ou mais novo: `npm test`. Não é preciso instalar nada. O GitHub executa os mesmos testes a cada envio.

## Privacidade

- A política de segurança da página só permite conexão com o próprio site.
- O worker que recebe o exame perde o acesso à rede depois de carregar o programa e antes de ler qualquer arquivo.
- Não há cookies, armazenamento local, análise de uso nem fontes externas.
- O arquivo de progresso (`.craniomolde`) contém as imagens do crânio, sem o nome do paciente. Imagem de crânio também é dado de saúde.
- Os arquivos exportados e os registros usam um código, nunca o nome.

## Créditos

<p><img src="docs/marcas/unioeste.png" height="70" alt="Unioeste, Universidade Estadual do Oeste do Paraná">&nbsp;&nbsp;&nbsp;&nbsp;<img src="docs/marcas/parana.png" height="100" alt="Paraná, Governo do Estado"></p>

O CranioMolde nasceu de um Trabalho de Conclusão do Curso de Medicina Prof. Dr. Orival Alves e de um projeto de Iniciação Científica (Edital PIC-PIBIC nº 010/2025-PRPPG) da Universidade Estadual do Oeste do Paraná (Unioeste), instituição pública do Estado do Paraná. O estudo foi feito no Hospital Universitário do Oeste do Paraná (HUOP), em Cascavel.

| Nome | Função |
|---|---|
| Filipi da Silva Araujo | Autor do TCC, da iniciação científica e do CranioMolde; primeiro autor do artigo. Acadêmico de Medicina durante o estudo, hoje médico |
| Marcius Benigno Marques dos Santos | Orientador do TCC e da iniciação científica; coautor do artigo. Médico neurocirurgião e docente da Unioeste |
| Paulo Ricardo Correa Schmidt | Coautor do artigo. Médico neurocirurgião |
| Gabriela Cavalieri de Oliveira | Coautora do artigo. Médica Neurocirurgiã |
| Laura Maria Milharezi de Souza | Coautora do artigo. Acadêmica de Medicina |
| Edson Kichie Mario Noguchi | Coautor do artigo. Acadêmico de Medicina |
| Manuela Yphyn Faria Sung | Coautora do artigo. Acadêmica de Medicina |
| Maria Helena Adriano | Coautora do artigo. Acadêmica de Medicina |

Artigo: ARAUJO, F. S. *et al.* Cranioplastia com prótese confeccionada por molde impresso em 3D em paciente vítima de trauma cranioencefálico grave. *Varia Scientia – Ciências da Saúde*, v. 11, n. 1, 2025. DOI: [10.48075/vscs.v11i1.36386](https://doi.org/10.48075/vscs.v11i1.36386).

Os logotipos pertencem à Unioeste e ao Governo do Estado do Paraná e não estão cobertos pela licença do código.

## Licença

Código próprio sob [AGPL-3.0-or-later](LICENSE), escolhida porque o fatiador embutido (CuraEngine) usa a mesma licença. Quem publicar uma versão modificada precisa publicar também o código.
