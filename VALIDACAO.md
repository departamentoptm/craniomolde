# Validação dimensional

Versão 1.0.0, de 27/12/2026. Unidade: milímetro. Escala: 1:1.

**Erro digital máximo declarado: 0,33 mm** (meta: 0,5 mm). É o maior erro encontrado ao reconstruir objetos de dimensões conhecidas pelo caminho completo: DICOM → superfície → prótese → STL relido.

Esse valor é só do programa. Somam-se a ele a resolução da tomografia, o limiar de osso, a impressora (± 0,1 mm segundo os fabricantes citados no TCC), a esterilização e a moldagem do PMMA. **Nenhum molde gerado por este programa foi impresso e medido até agora.**

## 1. Objetos de dimensões conhecidas

Os objetos são gravados como DICOM, com volume parcial, e lidos pelo mesmo código do exame real. Repita em **Menu → Validar medidas** ou com `npm test`.

| Objeto | Medido (mm) | Erro médio | Hausdorff 95% | Erro máximo |
|---|---|---|---|---|
| Bloco 60 × 40 × 30, axial 0,45 × 0,625 mm | 59,95 × 40,01 × 30,00 | 0,007 | 0,027 | 0,027 |
| Esfera de 50, axial 0,45 × 0,625 mm | 49,97 × 50,05 × 49,85 | 0,010 | 0,051 | 0,078 |
| Bloco, cortes de 1,25 mm | 60,00 × 40,00 × 30,00 | 0,003 | 0,000 | 0,125 |
| Bloco, gantry inclinado 15° | 59,99 × 40,10 × 30,00 | 0,017 | 0,055 | 0,155 |
| Esfera, aquisição oblíqua | 50,07 × 50,04 × 50,13 | 0,022 | 0,063 | 0,110 |
| Prótese automática, lado oposto | 20,64 cm³ (real 20,59) | 0,018 | 0,082 | 0,311 |
| Prótese automática, pela borda | 20,65 cm³ (real 20,59) | 0,039 | 0,082 | 0,327 |

Condição do teste: limiar no ponto médio entre osso e fundo, onde fica a borda verdadeira do objeto. A espessura pedida de 6,00 mm resultou em 5,95 mm medidos na malha.

## 2. Exame real, comparado com a referência feita no 3D Slicer

Um exame (295 cortes, 0,449 × 0,449 × 0,625 mm, JPEG 2000 sem perda), com uma falha frontotemporal de 138 cm².

| Conferência | Resultado |
|---|---|
| Volume decodificado × SimpleITK/GDCM | Idêntico em todos os 77 milhões de voxels |
| Mesmo exame, regravado com os nomes que a janela de salvar da GE usa | 903 arquivos soltos, sem DICOMDIR: séries reconhecidas e mesma conferência geométrica. Falta repetir com um exame salvo no hospital |
| SpacingBetweenSlices do exame | Declarava 3,75 mm; o passo real é 0,625 mm. O programa usou o real e avisou |
| Prótese automática × segmentação de referência | Média 1,42 mm; Hausdorff 95% 2,97 mm; máxima 4,96 mm |
| Volume da prótese | 72,3 cm³ (referência: 79,9 cm³) |
| Molde montado | 139,6 × 166,6 × 49,6 mm (referência: 145,0 × 160,4 × 52,8 mm) |
| Molde × prótese (conferência independente) | Interseção de 7,4 mm³ em 72.305 mm³; 99,75% da superfície da prótese encostada no molde |
| Malhas exportadas (conferidas no trimesh) | Um só corpo, fechadas, sem arestas soltas |

A diferença para a referência não é erro de medida: as duas peças têm curvatura e espessura escolhidas de formas diferentes. Não há uma resposta única para a forma do osso perdido.

## 3. Falhas virtuais no osso íntegro do mesmo exame

Regiões íntegras foram apagadas e reconstruídas. A resposta certa é o próprio osso.

| Região | Área | Erro médio | 95% | Método |
|---|---|---|---|---|
| Frontal esquerda | 47 cm² | 0,50 | 2,05 | Pela borda |
| Parietal posterior esquerda | 57 cm² | 0,82 | 2,15 | Pela borda |
| Occipital, linha média | 34 cm² | 0,47 | 1,22 | Pela borda |
| Temporal esquerda grande, com a falha real do outro lado | 86 cm² | 0,30 | 0,81 | Pela borda |
| Frontal bilateral (lado esquerdo) | 21 cm² | 0,26 | 0,83 | Pela borda |
| Parietal pequena | 15 cm² | 0,44 | 1,11 | Pela borda |

Nesses casos o lado oposto não estava íntegro, e o programa passou sozinho para a continuação da borda. Duas falhas virtuais (frontal da linha média e vértice) tocaram a falha real e foram tratadas como uma só.

## 4. Efeito do limiar de osso

No exame real, mudar o limiar desloca a superfície do crânio (mediana): 200 HU, 0,09 mm; 450 HU, 0,13 mm; 600 HU, 0,28 mm, sempre em relação a 300 HU. Use o mesmo limiar do começo ao fim.

## 5. Fatiador

| Peça e impressora | Peça (mm) | G-code relido (mm) | Volume extrudado | Tempo |
|---|---|---|---|---|
| Base, Ender 3 | 139,96 × 163,48 × 35,73 | 139,96 × 163,48 × 35,60 | 106% | 23 h 14 min |
| Base, K1 Max | 145,58 × 162,44 × 42,79 | 145,58 × 162,44 × 42,60 | 106% | 6 h 39 min |
| Tampa, K1 Max | 145,58 × 162,44 × 44,24 | 145,58 × 162,44 × 44,20 | 109% | 9 h 49 min |

O G-code só fica disponível se passar em sete conferências: largura e comprimento, altura, camadas, volume, limites da impressora, temperaturas e integridade. **Nenhum G-code foi executado em impressora real.** Acompanhe a primeira impressão do começo ao fim, em especial a rotina inicial da K1 Max, que usa as macros da própria impressora.

## 6. Critérios de aceitação

| Critério | Situação | Como verificar |
|---|---|---|
| Funciona só pela web, no GitHub Pages | Atendido no Chromium; Firefox, Edge e Safari não testados | Publicar e abrir nos computadores do hospital |
| Verifica a capacidade do computador | Atendido | Menu → Este computador |
| Pasta DICOM, DICOMDIR, várias séries | Atendido | Abrir a pasta; a etapa 1 lista as séries e confere o DICOMDIR |
| 3D e cortes sagital, coronal e axial | Atendido | Etapa 2 |
| Modos automático e manual, com edição visível | Atendido | Etapas 2, 3 e 4; nenhuma opção de curvatura vem marcada |
| Medidas em mm, 1:1, erro declarado | Atendido digitalmente; falta medir uma peça impressa | Rodapé, etapa 4, relatório e Menu → Validar medidas |
| Exportação separada em STL binário, ASCII e 3MF | Atendido | Etapa 7 |
| Aviso experimental e confirmação das medidas | Atendido | Rodapé permanente; a etapa 7 só exporta após a confirmação |
| Processamento local, dados apagados ao fechar | Atendido | Aba Rede do navegador (F12) durante o uso; nenhuma conexão externa nos testes |
| Fatiador embutido com G-code validado | Atendido digitalmente; falta imprimir | Etapa 6 |

## 7. O que falta antes do uso em paciente

1. Imprimir um objeto de calibração e um molde, medir com paquímetro e registrar a diferença.
2. Repetir a comparação com os outros casos já operados e com falhas de tipos diferentes. Até aqui, só um exame real foi testado.
3. Conferir uma prótese de PMMA conformada no molde contra o modelo digital.
4. Submeter o uso ao comitê de ética e à área regulatória do hospital. Declarar que o programa não é dispositivo médico não define, sozinho, o enquadramento sanitário: ele depende da finalidade. No Brasil, consulte a RDC 657/2022 (software como dispositivo médico) e a RDC 925/2024 (dispositivos personalizados) da Anvisa.
