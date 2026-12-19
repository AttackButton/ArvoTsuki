# Testar o OCR

[English](ocr.md) · [Manual do usuário](manual.pt-BR.md) · [Todos os guias](README.pt-BR.md)

Confira os [requisitos de compilação](../README.pt-BR.md#como-compilar) e execute `npm ci` na raiz do repositório. Os testes de reconhecimento usam o mesmo Tesseract.js e os mesmos modelos de inglês e português do aplicativo, sem conexão com a internet. Na primeira execução dos testes da interface, pode ser necessário baixar o Electron.

## Reconhecimento e organização do texto

Execute `npm run test:ocr`. O [gerador de páginas](../tests/synthetic/ocr-unit/pages.ts) desenha o texto na memória com uma fonte que acompanha o PDF.js. Entre os exemplos há um fundo escuro, uma folha pautada, um recibo e um texto com oito parágrafos em 35 linhas. Os testes verificam como o motor agrupa linhas, reúne palavras divididas na margem e localiza o texto na página.

Se houver erro de reconhecimento, compare as palavras e suas coordenadas com as linhas do gerador. Se as palavras estiverem certas, mas a ordem de leitura estiver errada, confira os [testes de organização do texto](../tests/ocr-layout.test.ts). Alguns fornecem diretamente os retângulos das palavras para reproduzir leituras ambíguas.

## No aplicativo

Execute `npm run test:e2e -- ocr` para compilar o aplicativo e abrir o Electron com perfis temporários. Os [testes de imagens e PDFs](../tests/e2e/ocr-local.spec.ts) desenham placas, leem áreas selecionadas e geram um PDF com uma página digitalizada. Os testes de [revisão](../tests/e2e/ocr-proofreading.spec.ts) e [saída](../tests/e2e/ocr-output.spec.ts) também usam exemplos controlados para verificar correções, formatação e inserção na nota.

Para acrescentar um caso, descreva a disposição do texto com algumas linhas fictícias. Gere o material na memória ou no perfil temporário. Mantenha digitalizações, capturas de tela, documentos pessoais e resultados de testes fora dos commits.

[Como contribuir (em inglês)](../CONTRIBUTING.md) · [Copiar texto de uma imagem](README.pt-BR.md#copiar-texto-de-uma-imagem)
