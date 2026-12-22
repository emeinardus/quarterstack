// SPDX-License-Identifier: AGPL-3.0-only
// Optional deployment template for Vercel; the application itself knows nothing about Vercel.
// A Vercel project that builds from source has its root directory here. Every request is rewritten to this
// function (vercel.json), which hands it to the generic serverless handler built into apps/api/dist.
module.exports = require("../../../apps/api/dist/serverless.js").default;
