// Vercel Function entry: serves every /api/* request with the Express app
// compiled from backend/ (see buildCommand in vercel.json).
module.exports = require("../backend/dist/index.js").default;
