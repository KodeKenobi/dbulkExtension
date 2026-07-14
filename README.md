# Page Translator to English

A Visual Studio Code extension that translates all visible text in the active editor document to English.

## What it does

- Adds a command: **Page Translator: Translate Active Page to English**
- Translates every line in the current document
- Supports pluggable providers:
  - `mock` (safe local test mode)
  - `libretranslate` (real translation over HTTP)

## Extension settings

- `pageTranslator.provider`: `mock` or `libretranslate`
- `pageTranslator.apiUrl`: translation endpoint URL
- `pageTranslator.apiKey`: optional API key
- `pageTranslator.batchSize`: lines per translation request
- `pageTranslator.skipEmptyLines`: skip empty lines

## Quick start

1. Install dependencies:

   npm install

2. Compile:

   npm run compile

3. Run extension in development:

   Press F5 in VS Code.

4. Open any text file and run command:

   **Page Translator: Translate Active Page to English**

## Notes

- The `mock` provider prepends `[EN]` to text so you can verify full-document replacement.
- For real translation, switch provider to `libretranslate` in settings.
