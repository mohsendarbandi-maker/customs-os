# Step 1 — shared FilePicker

- Feature flag: \`VITE_FEATURE_UNIVERSAL_FILE_PICKER\`; default is \`false\`.
- The first adoption is the PDF Studio import path. Its callback is the existing \`loadFiles(files)\`; no upload or storage function is replaced.
- PDF thumbnails are generated one page at a time and canvases are released after each page. Selected-page PDF generation runs in a dedicated browser Web Worker.
- Existing dependencies are reused: \`pdfjs-dist\` (Apache-2.0) and \`pdf-lib\` (MIT). No dependency or font was added in this step.
- No Worker binding, server API, paid Cloudflare feature, new storage provider, bucket, or migration is introduced. There is therefore no Cloudflare free-tier quota or payment-method requirement added by this PR.
- The original upload/storage flow remains unchanged. This picker only returns \`File\` objects to the existing callback.
- Directory and ZIP compatibility modes are intended for the File Manager adoption PR; they do not parse or transform their contents.
