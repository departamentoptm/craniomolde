# Componentes de terceiros

Todos são livres e gratuitos e estão incluídos em `vendor/`. Os textos das licenças estão em `vendor/licencas/`.

| Componente | Versão | Uso | Licença |
|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | 0.188.0 | Visualização 3D; tabelas de marching cubes | MIT |
| [Manifold](https://github.com/elalish/manifold) (inclui Clipper2) | 4.0.0 | Operações booleanas e malhas fechadas | Apache-2.0 (Clipper2: BSL-1.0) |
| [fflate](https://github.com/101arrowz/fflate) | 0.8.4 | ZIP, GZIP e 3MF | MIT |
| [dicomParser](https://github.com/cornerstonejs/dicomParser) | 1.8.21 | Leitura de DICOM | MIT |
| [codec-openjpeg](https://github.com/cornerstonejs/codecs) | 1.3.7 | JPEG 2000 (OpenJPEG) | MIT; OpenJPEG BSD-2-Clause |
| [codec-charls](https://github.com/cornerstonejs/codecs) | 1.2.8 | JPEG-LS (CharLS) | MIT; CharLS BSD-3-Clause |
| [codec-libjpeg-turbo-8bit](https://github.com/cornerstonejs/codecs) | 1.2.9 | JPEG (libjpeg-turbo) | ISC; libjpeg-turbo IJG/BSD-3-Clause |
| [jpeg-lossless-decoder-js](https://github.com/rii-mango/JPEGLosslessDecoderJS) | 2.1.2 | JPEG Lossless | MIT |
| [CuraEngine](https://github.com/Ultimaker/CuraEngine) via [cura-wasm](https://github.com/Cloud-CNC/cura-wasm) | commit `d509e7e`, cura-wasm 1.5.2 | Fatiador | **AGPL-3.0**; cura-wasm MIT |
| [cura-wasm-definitions](https://github.com/Cloud-CNC/cura-wasm-definitions) | 1.5.1 | Parâmetros de impressão | LGPL-3.0 |
| [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) | — | Fonte | OFL-1.1 |

## Código-fonte do CuraEngine (exigência da AGPL)

- Fonte: https://github.com/Ultimaker/CuraEngine/tree/d509e7e14975e55a02667b4857640c0fe7ee069f
- Alterações e receita de compilação: `vendor/cura/fonte/` (`Dockerfile`, `Make.sh` e `CuraEngine.patch`, do projeto cura-wasm).
- Mudança feita aqui: o binário WebAssembly foi separado do arquivo JavaScript (`CuraEngine.wasm`), sem alteração do conteúdo.
- `vendor/cura/definicoes.json` foi gerado por `tools/gerar_definicoes_cura.py`.

Para maior garantia de disponibilidade, mantenha uma cópia (fork) do repositório do CuraEngine nesse commit.

## Referência conceitual

3D Slicer e a extensão Baffle Planner inspiraram o fluxo. Nenhum código deles foi usado.
