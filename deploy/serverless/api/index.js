// SPDX-License-Identifier: AGPL-3.0-only
// Entry of the serverless bundle: a plain Node (req, res) handler. Everything else is in lib/quarterstack.js.
module.exports = require("../lib/quarterstack.js").default;
