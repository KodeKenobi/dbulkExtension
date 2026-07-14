import * as vscode from "vscode";

type ProviderName = "mock" | "libretranslate";

interface TranslationProvider {
  translateBatch(input: string[], options: ProviderOptions): Promise<string[]>;
}

interface ProviderOptions {
  apiUrl: string;
  apiKey: string;
}

class MockTranslationProvider implements TranslationProvider {
  async translateBatch(input: string[]): Promise<string[]> {
    return input.map((line) => `[EN] ${line}`);
  }
}

class LibreTranslateProvider implements TranslationProvider {
  async translateBatch(
    input: string[],
    options: ProviderOptions,
  ): Promise<string[]> {
    const body = {
      q: input,
      source: "auto",
      target: "en",
      format: "text",
      api_key: options.apiKey || undefined,
    };

    const response = await fetch(options.apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const details = await response.text();
      throw new Error(
        `Translation request failed (${response.status}): ${details}`,
      );
    }

    const json = (await response.json()) as {
      translatedText?: string | string[];
    };

    if (Array.isArray(json.translatedText)) {
      if (json.translatedText.length !== input.length) {
        throw new Error("Provider returned unexpected item count.");
      }
      return json.translatedText;
    }

    if (typeof json.translatedText === "string") {
      if (input.length === 1) {
        return [json.translatedText];
      }
      throw new Error("Provider returned one item for a multi-item request.");
    }

    throw new Error("Provider response did not include translatedText.");
  }
}

function getProvider(name: ProviderName): TranslationProvider {
  if (name === "libretranslate") {
    return new LibreTranslateProvider();
  }
  return new MockTranslationProvider();
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function translateActiveDocumentToEnglish(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showWarningMessage(
      "Open a file first to translate its text.",
    );
    return;
  }

  const document = editor.document;
  if (document.isClosed) {
    void vscode.window.showWarningMessage(
      "The active document is not available.",
    );
    return;
  }

  const config = vscode.workspace.getConfiguration("pageTranslator");
  const providerName = config.get<ProviderName>("provider", "mock");
  const apiUrl = config.get<string>(
    "apiUrl",
    "https://libretranslate.de/translate",
  );
  const apiKey = config.get<string>("apiKey", "");
  const batchSize = config.get<number>("batchSize", 20);
  const skipEmptyLines = config.get<boolean>("skipEmptyLines", true);

  const provider = getProvider(providerName);

  const totalLines = document.lineCount;
  const lineText: string[] = [];
  const lineIndexes: number[] = [];

  for (let i = 0; i < totalLines; i += 1) {
    const text = document.lineAt(i).text;
    if (skipEmptyLines && text.trim().length === 0) {
      continue;
    }
    lineText.push(text);
    lineIndexes.push(i);
  }

  if (lineText.length === 0) {
    void vscode.window.showInformationMessage("No translatable text found.");
    return;
  }

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "Translating active page to English",
      cancellable: false,
    },
    async (progress) => {
      const translatedByLine = new Map<number, string>();
      const textBatches = chunkArray(lineText, Math.max(1, batchSize));
      const indexBatches = chunkArray(lineIndexes, Math.max(1, batchSize));

      for (let i = 0; i < textBatches.length; i += 1) {
        progress.report({
          message: `Batch ${i + 1}/${textBatches.length}`,
        });

        const translated = await provider.translateBatch(textBatches[i], {
          apiUrl,
          apiKey,
        });

        if (translated.length !== indexBatches[i].length) {
          throw new Error(
            "Provider returned a different number of lines than requested.",
          );
        }

        for (let j = 0; j < translated.length; j += 1) {
          translatedByLine.set(indexBatches[i][j], translated[j]);
        }
      }

      await editor.edit((editBuilder) => {
        for (let i = 0; i < totalLines; i += 1) {
          const replacement = translatedByLine.get(i);
          if (replacement === undefined) {
            continue;
          }

          const line = document.lineAt(i);
          editBuilder.replace(line.range, replacement);
        }
      });
    },
  );

  void vscode.window.showInformationMessage("Page text translated to English.");
}

export function activate(context: vscode.ExtensionContext): void {
  const disposable = vscode.commands.registerCommand(
    "pageTranslator.translateToEnglish",
    async () => {
      try {
        await translateActiveDocumentToEnglish();
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        void vscode.window.showErrorMessage(`Translation failed: ${message}`);
      }
    },
  );

  context.subscriptions.push(disposable);
}

export function deactivate(): void {
  // No resources to dispose.
}
