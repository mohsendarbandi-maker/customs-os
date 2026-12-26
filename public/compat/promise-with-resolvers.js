(function () {
  if (typeof Promise.withResolvers === 'function') return;

  // PDF.js 4.x uses Promise.withResolvers. Older Safari/WebKit versions do not
  // implement it yet; install the smallest standards-compatible fallback before
  // any application module (including PDF.js) is evaluated.
  Promise.withResolvers = function () {
    var resolvePromise;
    var rejectPromise;
    var promise = new Promise(function (resolve, reject) {
      resolvePromise = resolve;
      rejectPromise = reject;
    });
    return {
      promise: promise,
      resolve: resolvePromise,
      reject: rejectPromise
    };
  };
})();
