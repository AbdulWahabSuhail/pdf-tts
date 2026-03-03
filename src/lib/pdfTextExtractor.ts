const MIN_TEXT_LENGTH = 10;
let pdfParsePromise: Promise<any> | null = null;
let pdfjsPromise: Promise<any> | null = null;

export function normalizeExtracted(text: string): string {
  text = text
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\t]+/g, ' ')
    .replace(/\s+\n/g, '\n')
    .replace(/\n\s+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ');

  for (let i = 0; i < 3; i++) {
    const before = text;
    text = text
      .replace(/([\u0600-\u06FF])[\t]+([\u0600-\u06FF])/g, '$1$2')
      .replace(/([\u0600-\u06FF])[\u00A0]+([\u0600-\u06FF])/g, '$1$2')
      .replace(/([\u0600-\u06FF])[\u2000-\u200A]+([\u0600-\u06FF])/g, '$1$2');
    if (text === before) break;
  }

  text = text
    .split(/\r?\n/)
    .map((line) => {
      const arabicCount = (line.match(/[\u0600-\u06FF]/g) || []).length;
      const letterCount = (line.match(/[\p{L}]/gu) || []).length || 1;
      const ratio = arabicCount / letterCount;
      if (ratio >= 0.6) {
        const tokens = line.split(/\s+/).filter(Boolean);
        return tokens.reverse().join(' ');
      }
      return line;
    })
    .join('\n');

  return text.trim();
}

export async function extractTextFromPdfBuffer(buffer: ArrayBuffer): Promise<string> {
  // Try pdf-parse first (more reliable for serverless environments)
  try {
    if (!pdfParsePromise) {
      pdfParsePromise = import('pdf-parse');
    }
    const pdfParse = await pdfParsePromise;
    const data = await pdfParse(Buffer.from(buffer));
    const text = data.text || '';
    const normalized = normalizeExtracted(text);
    
    if (normalized.length >= MIN_TEXT_LENGTH) {
      return normalized;
    }
    // If pdf-parse didn't extract enough text, fall back to pdfjs-dist
    console.log('pdf-parse extracted insufficient text, trying pdfjs-dist...');
  } catch (pdfParseError) {
    console.log('pdf-parse failed, trying pdfjs-dist...', (pdfParseError as Error).message);
  }

  // Fallback to pdfjs-dist if pdf-parse fails or extracts insufficient text
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      try {
        // Use the standard build entry point
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const pdfjs = await import('pdfjs-dist/build/pdf.mjs') as any;
        // Check if it has getDocument
        if (pdfjs && typeof pdfjs.getDocument === 'function') {
          return pdfjs;
        }
        // Try default export
        if (pdfjs.default && typeof pdfjs.default.getDocument === 'function') {
          return pdfjs.default;
        }
        throw new Error('getDocument not found');
      } catch (error1) {
        // Try legacy build
        try {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs') as any;
          if (pdfjs && typeof pdfjs.getDocument === 'function') {
            return pdfjs;
          }
          if (pdfjs.default && typeof pdfjs.default.getDocument === 'function') {
            return pdfjs.default;
          }
          throw new Error('getDocument not found in legacy build');
        } catch (error2) {
          throw new Error(`Both builds failed: ${(error1 as Error).message}; ${(error2 as Error).message}`);
        }
      }
    })();
  }

  let pdfjsLib: any;
  try {
    pdfjsLib = await pdfjsPromise;
    if (!pdfjsLib || typeof pdfjsLib.getDocument !== 'function') {
      throw new Error('pdfjs-dist loaded but getDocument function not found');
    }
  } catch (error) {
    pdfjsPromise = null;
    throw new Error(
      `Failed to load PDF libraries. pdf-parse and pdfjs-dist both failed. Details: ${(error as Error).message}`
    );
  }

  try {
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    const doc = await loadingTask.promise;
    let fullText = '';

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const strings = content.items.map((item: any) => item?.str ?? '');
      const pageText = strings.join(' ').replace(/\s{2,}/g, ' ').trim();
      if (pageText) {
        fullText += (fullText ? '\n\n' : '') + pageText;
      }
    }

    const normalized = normalizeExtracted(fullText);
    if (normalized.length < MIN_TEXT_LENGTH) {
      throw new Error('Could not extract readable text from PDF. Provide a selectable-text PDF.');
    }

    return normalized;
  } catch (error) {
    throw new Error(
      `PDF text extraction failed with pdfjs-dist: ${(error as Error).message}`
    );
  }
}

