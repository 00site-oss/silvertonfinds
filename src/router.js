const express = require('express');
// Express 4 doesn't catch errors from async handlers; this router passes them to the error page.
module.exports = function router() {
  const r = express.Router();
  const safe = (f) => f.length > 3 ? f : (req, res, next) => Promise.resolve(f(req, res, next)).catch(next);
  for (const m of ['get', 'post']) { const add = r[m].bind(r); r[m] = (p, ...h) => add(p, ...h.map(safe)); }
  return r;
};
