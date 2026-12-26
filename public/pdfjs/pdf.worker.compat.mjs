// Install the WebKit Promise.withResolvers compatibility layer inside the worker
// global before loading the self-hosted PDF.js legacy worker implementation.
import '../compat/promise-with-resolvers.js';
import './pdf.worker.min.mjs';
