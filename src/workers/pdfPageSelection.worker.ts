import { createPdfFromSelectedPages } from '../lib/pdfFilePicker';

type WorkerRequest = { id: string; file: File; selectedPageIndexes: number[] };
const context = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

context.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, file, selectedPageIndexes } = event.data;
  try {
    const bytes = await createPdfFromSelectedPages(file, selectedPageIndexes);
    const output = new Uint8Array(bytes.byteLength);
    output.set(bytes);
    context.postMessage({ id, bytes: output.buffer }, [output.buffer]);
  } catch (reason) {
    context.postMessage({ id, error: reason instanceof Error ? reason.message : 'ساخت PDF انتخاب‌شده ناموفق بود.' });
  }
};
