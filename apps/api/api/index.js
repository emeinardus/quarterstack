// SPDX-License-Identifier: AGPL-3.0-only
// Vercel Function entry. Built by `tsc -b` into ../dist; every request is rewritten here (see vercel.json).
module.exports = require("../dist/serverless.js").default;
